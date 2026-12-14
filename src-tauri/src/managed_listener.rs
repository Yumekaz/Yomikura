use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};
use windows::Win32::{
    Foundation::ERROR_INSUFFICIENT_BUFFER,
    NetworkManagement::IpHelper::{
        GetExtendedTcpTable, MIB_TCP6ROW_OWNER_PID, MIB_TCPROW_OWNER_PID, MIB_TCP_STATE_LISTEN,
        TCP_TABLE_OWNER_PID_LISTENER,
    },
    Networking::WinSock::{ADDRESS_FAMILY, AF_INET, AF_INET6},
};

const UNVERIFIED: &str = "Windows could not verify the local library's listening port.";

fn listeners(family: ADDRESS_FAMILY) -> Result<Vec<u32>, String> {
    let mut bytes = 8192u32;
    for _ in 0..3 {
        if bytes > 4 * 1024 * 1024 {
            break;
        }
        let capacity = bytes;
        let mut table = vec![0u32; bytes.div_ceil(4) as usize];
        // SAFETY: The DWORD-aligned buffer covers the advertised size for this call.
        let status = unsafe {
            GetExtendedTcpTable(
                Some(table.as_mut_ptr().cast()),
                &mut bytes,
                false,
                family.0.into(),
                TCP_TABLE_OWNER_PID_LISTENER,
                0,
            )
        };
        if status == ERROR_INSUFFICIENT_BUFFER.0 {
            continue;
        }
        if status != 0 || bytes < 4 || bytes > capacity {
            break;
        }
        table.truncate(bytes as usize / 4);
        return Ok(table);
    }
    Err(UNVERIFIED.into())
}

struct ListenerTables {
    ipv4: Vec<u32>,
    ipv6: Vec<u32>,
}

impl ListenerTables {
    fn capture() -> Result<Self, String> {
        let ipv4 = listeners(AF_INET)?;
        let ipv6 = listeners(AF_INET6)?;
        Ok(Self { ipv4, ipv6 })
    }

    fn rows(&self) -> Result<(&[MIB_TCPROW_OWNER_PID], &[MIB_TCP6ROW_OWNER_PID]), String> {
        let Self { ipv4, ipv6 } = self;
        // SAFETY: Both OWNER_PID tables start with a DWORD count, followed by
        // DWORD-aligned rows containing only integers. Bound the count by actual storage.
        let (_, rows4, _) = unsafe { ipv4[1..].align_to::<MIB_TCPROW_OWNER_PID>() };
        let (_, rows6, _) = unsafe { ipv6[1..].align_to::<MIB_TCP6ROW_OWNER_PID>() };
        let rows4 = rows4.get(..ipv4[0] as usize).ok_or(UNVERIFIED)?;
        let rows6 = rows6.get(..ipv6[0] as usize).ok_or(UNVERIFIED)?;
        Ok((rows4, rows6))
    }
}

// Skip ambiguous bindings up front, including IPv6 wildcard listeners
// that may allow a separate IPv4 bind. Verify ownership again after spawn.
pub(super) fn occupied_ports() -> Result<std::collections::HashSet<u16>, String> {
    let tables = ListenerTables::capture()?;
    let (rows4, rows6) = tables.rows()?;
    Ok(endpoints(rows4, rows6)
        .filter_map(|(address, port, _, _)| {
            (address.is_unspecified() || address == Ipv4Addr::LOCALHOST)
                .then_some(u16::from_be(port as u16))
        })
        .collect())
}

// The caller checks the same live child handle before and after these snapshots.
pub(super) fn verify(port: u16, pid: u32) -> Result<(), String> {
    let tables = ListenerTables::capture()?;
    let (rows4, rows6) = tables.rows()?;
    if owns_loopback(port, pid, rows4, rows6) {
        Ok(())
    } else {
        Err(UNVERIFIED.into())
    }
}

fn endpoints<'a>(
    ipv4: &'a [MIB_TCPROW_OWNER_PID],
    ipv6: &'a [MIB_TCP6ROW_OWNER_PID],
) -> impl Iterator<Item = (IpAddr, u32, u32, u32)> + 'a {
    let v4 = ipv4.iter().map(|row| {
        (
            IpAddr::from(row.dwLocalAddr.to_ne_bytes()),
            row.dwLocalPort,
            row.dwOwningPid,
            row.dwState,
        )
    });
    let v6 = ipv6.iter().map(|row| {
        (
            IpAddr::from(Ipv6Addr::from(row.ucLocalAddr)).to_canonical(),
            row.dwLocalPort,
            row.dwOwningPid,
            row.dwState,
        )
    });
    v4.chain(v6)
}

fn owns_loopback(
    port: u16,
    pid: u32,
    ipv4: &[MIB_TCPROW_OWNER_PID],
    ipv6: &[MIB_TCP6ROW_OWNER_PID],
) -> bool {
    let mut found = false;
    for (address, raw_port, owner, state) in endpoints(ipv4, ipv6) {
        if u16::from_be(raw_port as u16) != port {
            continue;
        }
        // A wildcard could also service the IPv4 connection. Never accept it as proof.
        if address.is_unspecified() {
            return false;
        }
        if address == Ipv4Addr::LOCALHOST {
            if found || owner != pid || state != MIB_TCP_STATE_LISTEN.0 as u32 {
                return false;
            }
            found = true;
        }
    }
    found && port != 0 && pid != 0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn verifies_only_the_live_loopback_listener_owner() {
        let listener = std::net::TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        let pid = std::process::id();
        assert!(occupied_ports().unwrap().contains(&port));
        verify(port, pid).unwrap();
        assert!(verify(port, pid.wrapping_add(1)).is_err());
        drop(listener);
        assert!(verify(port, pid).is_err());
    }

    #[test]
    fn mapped_loopback_requires_an_unambiguous_exact_match() {
        let row = MIB_TCP6ROW_OWNER_PID {
            ucLocalAddr: Ipv4Addr::LOCALHOST.to_ipv6_mapped().octets(),
            dwLocalPort: 4567u16.to_be().into(),
            dwOwningPid: 42,
            dwState: MIB_TCP_STATE_LISTEN.0 as u32,
            ..Default::default()
        };
        assert!(owns_loopback(4567, 42, &[], &[row]));
        assert!(!owns_loopback(4568, 42, &[], &[row]));
        let other = MIB_TCP6ROW_OWNER_PID {
            dwOwningPid: 43,
            ..row
        };
        assert!(!owns_loopback(4567, 42, &[], &[row, other]));
        let wildcard = MIB_TCP6ROW_OWNER_PID {
            ucLocalAddr: [0; 16],
            ..row
        };
        assert!(!owns_loopback(4567, 42, &[], &[row, wildcard]));
    }
}
