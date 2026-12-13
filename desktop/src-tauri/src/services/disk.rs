use crate::models::system::{DiskCapacity, DiskInfo, DiskKind, DiskSnapshot};
use std::ffi::OsStr;
use sysinfo::{Disk, DiskKind as NativeDiskKind, DiskRefreshKind, Disks};

pub fn get_disk_snapshot() -> Result<DiskSnapshot, String> {
    let disks = get_disk_info()?;
    Ok(DiskSnapshot {
        disks,
        sampled_at: super::sampled_at_ms(),
    })
}

pub fn get_disk_info() -> Result<Vec<DiskInfo>, String> {
    let refresh = DiskRefreshKind::nothing().with_storage().with_kind();
    let disks = Disks::new_with_refreshed_list_specifics(refresh)
        .map_err(|error| format!("Failed to discover mounted volumes: {error}"))?;

    Ok(collect_volumes(&disks))
}

fn collect_volumes(disks: &[Disk]) -> Vec<DiskInfo> {
    let mut volumes: Vec<_> = disks
        .iter()
        .map(|disk| DiskInfo {
            name: display_text(disk.name()),
            mount_point: display_text(disk.mount_point().as_os_str()),
            file_system: display_text(disk.file_system()),
            kind: disk_kind(disk.kind()),
            capacity: disk_capacity(disk.total_space(), disk.available_space()),
            is_removable: disk.is_removable(),
            is_read_only: disk.is_read_only(),
        })
        .collect();

    volumes.sort_by(|left, right| left.mount_point.cmp(&right.mount_point));
    volumes
}

fn display_text(value: &OsStr) -> Option<String> {
    (!value.is_empty()).then(|| value.to_string_lossy().into_owned())
}

fn disk_kind(kind: NativeDiskKind) -> Option<DiskKind> {
    match kind {
        NativeDiskKind::SSD => Some(DiskKind::Ssd),
        NativeDiskKind::HDD => Some(DiskKind::Hdd),
        NativeDiskKind::Unknown(_) => None,
    }
}

fn disk_capacity(total: u64, available: u64) -> DiskCapacity {
    let used = total.checked_sub(available).filter(|_| total > 0);

    DiskCapacity {
        total: (total > 0).then_some(total),
        available: used.map(|_| available),
        used,
        usage: used.map(|bytes| bytes as f64 / total as f64 * 100.0),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, to_value};

    #[test]
    fn disk_snapshot_serializes_native_timestamp() {
        let snapshot = get_disk_snapshot().unwrap();
        assert!(snapshot.sampled_at.is_some());
        let json = to_value(snapshot).unwrap();
        assert!(json["disks"].is_array());
        assert!(json["sampledAt"].is_u64());
    }

    #[test]
    fn collects_native_volumes_with_valid_capacity() {
        let volumes = get_disk_info().expect("native disk discovery should succeed");

        for volume in volumes {
            if let (Some(total), Some(available), Some(used), Some(usage)) = (
                volume.capacity.total,
                volume.capacity.available,
                volume.capacity.used,
                volume.capacity.usage,
            ) {
                assert!(total > 0);
                assert_eq!(available.checked_add(used), Some(total));
                assert!((0.0..=100.0).contains(&usage));
            }
        }
    }

    #[test]
    fn collects_empty_volume_list() {
        assert!(collect_volumes(&[]).is_empty());
    }

    #[test]
    fn capacity_preserves_empty_and_full_volumes() {
        let empty = disk_capacity(u64::MAX, u64::MAX);
        assert_eq!(empty.used, Some(0));
        assert_eq!(empty.usage, Some(0.0));

        let full = disk_capacity(u64::MAX, 0);
        assert_eq!(full.available, Some(0));
        assert_eq!(full.used, Some(u64::MAX));
        assert_eq!(full.usage, Some(100.0));
    }

    #[test]
    fn calculates_utilization_from_used_bytes() {
        let capacity = disk_capacity(400, 300);
        assert_eq!(capacity.used, Some(100));
        assert_eq!(capacity.usage, Some(25.0));
    }

    #[test]
    fn zero_total_is_unavailable() {
        for available in [0, 1] {
            assert_eq!(
                disk_capacity(0, available),
                DiskCapacity {
                    total: None,
                    available: None,
                    used: None,
                    usage: None,
                }
            );
        }
    }

    #[test]
    fn available_greater_than_total_preserves_only_total() {
        assert_eq!(
            disk_capacity(100, 101),
            DiskCapacity {
                total: Some(100),
                available: None,
                used: None,
                usage: None,
            }
        );
    }

    #[test]
    fn uses_camel_case_fields_and_nullable_values_in_json() {
        let volume = DiskInfo {
            name: None,
            mount_point: Some("/".to_string()),
            file_system: Some("apfs".to_string()),
            kind: disk_kind(NativeDiskKind::SSD),
            capacity: disk_capacity(0, 0),
            is_removable: false,
            is_read_only: true,
        };

        assert_eq!(
            to_value(volume).unwrap(),
            json!({
                "name": null, "mountPoint": "/", "fileSystem": "apfs", "kind": "ssd",
                "total": null, "available": null, "used": null, "usage": null,
                "isRemovable": false, "isReadOnly": true
            })
        );
    }

    #[test]
    fn maps_known_and_unknown_disk_kinds() {
        assert!(matches!(
            disk_kind(NativeDiskKind::HDD),
            Some(DiskKind::Hdd)
        ));
        assert!(disk_kind(NativeDiskKind::Unknown(-1)).is_none());
        assert!(disk_kind(NativeDiskKind::Unknown(42)).is_none());
    }

    #[cfg(unix)]
    #[test]
    fn displays_non_utf8_mount_paths_lossily() {
        use std::os::unix::ffi::OsStrExt;

        let mount_point = OsStr::from_bytes(b"/Volumes/non-\xff");
        assert_eq!(
            display_text(mount_point).as_deref(),
            Some("/Volumes/non-\u{fffd}")
        );
        assert!(display_text(OsStr::new("")).is_none());
    }
}
