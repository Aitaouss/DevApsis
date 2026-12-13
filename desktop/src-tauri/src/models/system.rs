use serde::Serialize;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemInfo {
    pub os: String,
    pub architecture: String,
    pub family: String,
    pub os_version: Option<String>,
    pub kernel_version: Option<String>,
    pub hostname: Option<String>,
    pub physical_cores: Option<usize>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CpuInfo {
    pub sampled_at: Option<u64>,
    pub usage: Option<f32>,
    pub logical_cores: usize,
    pub brand: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoryInfo {
    pub sampled_at: Option<u64>,
    pub total: u64,
    pub used: u64,
    pub available: u64,
    pub free: u64,
    pub usage: Option<f64>,
    pub swap_total: u64,
    pub swap_used: u64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum DiskKind {
    Ssd,
    Hdd,
}

#[derive(Debug, PartialEq, Serialize)]
pub struct DiskCapacity {
    pub total: Option<u64>,
    pub available: Option<u64>,
    pub used: Option<u64>,
    pub usage: Option<f64>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiskInfo {
    pub name: Option<String>,
    pub mount_point: Option<String>,
    pub file_system: Option<String>,
    pub kind: Option<DiskKind>,
    #[serde(flatten)]
    pub capacity: DiskCapacity,
    pub is_removable: bool,
    pub is_read_only: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiskSnapshot {
    pub disks: Vec<DiskInfo>,
    pub sampled_at: Option<u64>,
}
