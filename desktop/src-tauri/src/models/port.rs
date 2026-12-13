use serde::Serialize;

#[derive(Clone, Copy, Debug, Hash, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Transport {
    Tcp,
    Udp,
}

#[derive(Clone, Copy, Debug, Hash, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum AddressFamily {
    Ipv4,
    Ipv6,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum BindingScope {
    Loopback,
    Wildcard,
    Specific,
    Unknown,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PortEndpoint {
    pub id: String,
    pub protocol: Transport,
    pub address_family: AddressFamily,
    pub local_address: Option<String>,
    pub local_port: u16,
    pub socket_state: &'static str,
    pub owner_pid: Option<u32>,
    pub owner_name: Option<String>,
    pub owner_start_time: Option<u64>,
    pub binding_scope: BindingScope,
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PortCoverage {
    pub inspected_processes: usize,
    pub inaccessible_processes: usize,
    pub skipped_processes: usize,
    pub skipped_socket_records: usize,
    pub unverified_owner_processes: usize,
    pub partial: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PortSnapshot {
    pub availability: &'static str,
    pub endpoints: Vec<PortEndpoint>,
    pub total_count: usize,
    pub tcp_listener_count: usize,
    pub udp_bound_count: usize,
    pub non_loopback_count: usize,
    pub sampled_at: Option<u64>,
    pub coverage: Option<PortCoverage>,
}
