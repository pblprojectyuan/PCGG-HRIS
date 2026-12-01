# Three-Layer Network Architecture Guide for PCGG

> **Operational runbook** (on-prem single-host alternative). Deployment rules
> and env vars: AGENTS.md §10 — the spec wins on any conflict.

## Introduction

The **Three-Layer Hierarchical Network Model** is a proven design framework that organizes network infrastructure into three distinct layers. This architecture provides scalability, redundancy, and simplified management—essential for organizations like the Presidential Commission on Good Government (PCGG).

This guide explains each layer in beginner-friendly terms with practical examples specific to PCGG's needs.

---

## Overview of the Three Layers

```
┌─────────────────────────────────────────────────────────┐
│                     CORE LAYER                          │
│  (High-speed backbone, connects distribution layers)   │
│         Devices: Core Switches, Routers                 │
└────────────────┬────────────────────────┬───────────────┘
                 │                        │
    ┌────────────┴────────────┐  ┌────────┴────────────┐
    │  DISTRIBUTION LAYER     │  │  DISTRIBUTION LAYER │
    │  (Policy enforcement,   │  │  (Routing between   │
    │   VLAN routing, ACLs)   │  │   access layers)    │
    │  Devices: L3 Switches   │  │  Devices: L3 Switches│
    └──┬──────────┬──────────┬┘  └┬──────────┬─────────┘
       │          │          │    │          │
  ┌────┴───┐ ┌───┴────┐ ┌───┴────┴───┐ ┌───┴────┐
  │ ACCESS │ │ ACCESS │ │   ACCESS   │ │ ACCESS │
  │ LAYER  │ │ LAYER  │ │   LAYER    │ │ LAYER  │
  │ (User  │ │ (Dept  │ │  (Server   │ │ (WiFi  │
  │ PCs)   │ │ Printers)│ │   Room)   │ │ APs)   │
  └────────┘ └────────┘ └────────────┘ └────────┘
```

---

## Layer 1: Access Layer

### Purpose and Responsibilities

The **Access Layer** is where end-user devices connect to the network. Think of it as the "front door" of your network infrastructure.

**Main Functions:**
- Provide network connectivity to end devices (computers, printers, phones, IoT devices)
- Port security and basic access control
- Power over Ethernet (PoE) for devices like IP phones and wireless access points
- VLAN assignment for traffic segmentation
- Quality of Service (QoS) for prioritizing traffic

### Devices Used

| Device Type | Purpose | Example Models |
|-------------|---------|----------------|
| **Access Switches** | Connect end-user devices | Cisco Catalyst 2960-X, 3650 |
| **Wireless Access Points (APs)** | Provide WiFi connectivity | Cisco Aironet, Ubiquiti UniFi |
| **PoE Switches** | Power IP phones, cameras, APs | Cisco Catalyst 3650 PoE+ |

### Typical Configurations

**Port Configuration:**
```
- Speed: 1 Gbps per port (Gigabit Ethernet)
- Uplink: 10 Gbps to Distribution Layer
- Port Security: MAC address limiting
- VLAN Assignment: Based on department/function
- Spanning Tree: PortFast enabled on access ports
```

**Key Features:**
- **Port Security**: Limit which devices can connect
- **DHCP Snooping**: Prevent rogue DHCP servers
- **Dynamic ARP Inspection**: Prevent ARP spoofing attacks
- **Storm Control**: Prevent broadcast storms

---

## Layer 2: Distribution Layer

### Purpose and Responsibilities

The **Distribution Layer** acts as the "middle manager" of the network. It aggregates traffic from multiple access layer switches and implements policies before forwarding to the core.

**Main Functions:**
- Route between VLANs (inter-VLAN routing)
- Enforce security policies using Access Control Lists (ACLs)
- Aggregate access layer connections
- Implement Quality of Service (QoS) policies
- Provide redundancy and load balancing
- Filter and control traffic flow

### Devices Used

| Device Type | Purpose | Example Models |
|-------------|---------|----------------|
| **Layer 3 Switches** | VLAN routing, policy enforcement | Cisco Catalyst 3850, 4500-X |
| **Multilayer Switches** | Combine switching and routing | Cisco Catalyst 9300, 9400 |
| **Firewalls** | Advanced security filtering | Cisco ASA, Palo Alto |

### Typical Configurations

**Switch Configuration:**
```
- Speed: 10 Gbps downlinks to Access Layer
- Uplink: 40 Gbps to Core Layer
- Routing Protocols: OSPF, EIGRP
- Redundancy: HSRP/VRRP for gateway redundancy
- ACLs: Applied to VLANs for security
```

**Key Features:**
- **Inter-VLAN Routing**: Routes traffic between different VLANs
- **Policy-Based Routing**: Route traffic based on policies, not just destination
- **ACL Implementation**: Control which traffic can flow where
- **Aggregation**: Combine multiple access layer connections

---

## Layer 3: Core Layer

### Purpose and Responsibilities

The **Core Layer** is the "backbone" of the network. Its primary job is to move data as fast as possible between distribution layers and to external networks (Internet, WAN).

**Main Functions:**
- High-speed packet switching
- Connect distribution layers together
- Provide redundant paths for fault tolerance
- Route traffic to external networks (Internet, branch offices)
- Minimal processing—focus on speed

### Devices Used

| Device Type | Purpose | Example Models |
|-------------|---------|----------------|
| **Core Switches** | High-speed backbone switching | Cisco Catalyst 6800, 9500 |
| **Core Routers** | WAN connectivity, Internet gateway | Cisco ISR 4000, ASR 1000 |
| **Redundant Links** | Failover and load balancing | Multiple fiber connections |

### Typical Configurations

**Switch Configuration:**
```
- Speed: 40-100 Gbps links
- Redundancy: Dual core switches with redundant paths
- Routing Protocols: OSPF, BGP (for Internet)
- Minimal ACLs: Keep processing simple for speed
- High Availability: Sub-second failover
```

**Key Features:**
- **Speed**: Optimized for fast packet forwarding
- **Redundancy**: Multiple paths prevent single points of failure
- **Simplicity**: No complex policies—just fast routing
- **Scalability**: Easy to add new distribution layers

---

## VLANs (Virtual Local Area Networks)

### What are VLANs?

VLANs logically segment a physical network into multiple virtual networks. Devices in the same VLAN can communicate directly, while traffic between VLANs must go through a router (Layer 3 device).

### Benefits of VLANs

✅ **Security**: Isolate sensitive data (HR, Finance)  
✅ **Performance**: Reduce broadcast domains  
✅ **Organization**: Group users by department, not physical location  
✅ **Flexibility**: Easy to reorganize without rewiring  

### PCGG VLAN Design Example

| VLAN ID | VLAN Name | Subnet | Department/Purpose | Security Level |
|---------|-----------|--------|-------------------|----------------|
| **10** | MANAGEMENT | 10.0.10.0/24 | Network device management | High |
| **20** | EXECUTIVES | 10.0.20.0/24 | Commissioners, Directors | High |
| **30** | HR | 10.0.30.0/24 | Human Resources | High |
| **40** | FINANCE | 10.0.40.0/24 | Finance, Payroll | High |
| **50** | LEGAL | 10.0.50.0/24 | Legal Affairs | High |
| **60** | OPERATIONS | 10.0.60.0/24 | General staff | Medium |
| **70** | IT | 10.0.70.0/24 | IT Department | Medium |
| **80** | GUEST | 10.0.80.0/24 | Visitors, contractors | Low |
| **90** | SERVERS | 10.0.90.0/24 | Application servers | High |
| **100** | DMZ | 10.0.100.0/24 | Public-facing servers | Medium |
| **110** | PRINTERS | 10.0.110.0/24 | Network printers | Low |
| **120** | VOIP | 10.0.120.0/24 | IP Phones | Medium |
| **130** | SECURITY | 10.0.130.0/24 | Cameras, access control | Medium |

### VLAN Configuration Example

**On Access Layer Switch:**
```cisco
! Create VLANs
vlan 30
 name HR
vlan 40
 name FINANCE

! Assign port to VLAN
interface GigabitEthernet0/1
 switchport mode access
 switchport access vlan 30
 spanning-tree portfast

! Trunk port to Distribution Layer
interface GigabitEthernet0/48
 switchport mode trunk
 switchport trunk allowed vlan 10,20,30,40,50,60,70,80,90,100,110,120,130
```

**On Distribution Layer Switch (Inter-VLAN Routing):**
```cisco
! Enable IP routing
ip routing

! Create VLAN interfaces (SVIs)
interface Vlan30
 description HR Department
 ip address 10.0.30.1 255.255.255.0
 ip helper-address 10.0.90.10  ! DHCP server

interface Vlan40
 description Finance Department
 ip address 10.0.40.1 255.255.255.0
 ip helper-address 10.0.90.10
```

---

## ACLs (Access Control Lists)

### What are ACLs?

ACLs are rules that filter network traffic based on criteria like source/destination IP addresses, protocols, and ports. They act as a firewall within your network infrastructure.

### Types of ACLs

| Type | Description | Use Case |
|------|-------------|----------|
| **Standard ACL** | Filter based on source IP only | Simple traffic blocking |
| **Extended ACL** | Filter based on source, destination, protocol, port | Complex security policies |
| **Named ACL** | User-friendly names instead of numbers | Easier management |

### PCGG ACL Security Policies

#### Policy 1: Protect HR VLAN
**Requirement**: Only HR staff can access HR servers. Block all other departments.

```cisco
! Extended ACL to protect HR VLAN
ip access-list extended PROTECT_HR
 ! Allow HR VLAN to HR servers
 permit ip 10.0.30.0 0.0.0.255 10.0.90.0 0.0.0.255
 ! Allow IT for management
 permit ip 10.0.70.0 0.0.0.255 10.0.90.0 0.0.0.255
 ! Deny all other traffic to HR servers
 deny ip any 10.0.90.0 0.0.0.255
 ! Allow all other traffic
 permit ip any any

! Apply to VLAN interface
interface Vlan30
 ip access-group PROTECT_HR in
```

#### Policy 2: Isolate Guest Network
**Requirement**: Guests can access Internet only, no internal resources.

```cisco
ip access-list extended GUEST_ISOLATION
 ! Allow DNS
 permit udp 10.0.80.0 0.0.0.255 any eq 53
 ! Allow HTTP/HTTPS
 permit tcp 10.0.80.0 0.0.0.255 any eq 80
 permit tcp 10.0.80.0 0.0.0.255 any eq 443
 ! Deny all internal networks
 deny ip 10.0.80.0 0.0.0.255 10.0.0.0 0.0.255.255
 ! Allow Internet access
 permit ip 10.0.80.0 0.0.0.255 any

interface Vlan80
 ip access-group GUEST_ISOLATION in
```

#### Policy 3: Protect Finance Systems
**Requirement**: Only Finance and Executives can access payroll system (10.0.90.50).

```cisco
ip access-list extended PROTECT_PAYROLL
 ! Allow Finance VLAN
 permit ip 10.0.20.0 0.0.0.255 host 10.0.90.50
 ! Allow Executives VLAN
 permit ip 10.0.40.0 0.0.0.255 host 10.0.90.50
 ! Allow IT for management
 permit ip 10.0.70.0 0.0.0.255 host 10.0.90.50
 ! Deny everyone else
 deny ip any host 10.0.90.50
 ! Allow other traffic
 permit ip any any

! Apply to server VLAN
interface Vlan90
 ip access-group PROTECT_PAYROLL in
```

#### Policy 4: Management VLAN Security
**Requirement**: Only IT can access network device management interfaces.

```cisco
ip access-list extended MANAGEMENT_ACCESS
 ! Allow IT VLAN to management VLAN
 permit ip 10.0.70.0 0.0.0.255 10.0.10.0 0.0.0.255
 ! Deny all others
 deny ip any 10.0.10.0 0.0.0.255
 ! Allow other traffic
 permit ip any any

interface Vlan10
 ip access-group MANAGEMENT_ACCESS in
```

### ACL Best Practices

1. **Implicit Deny**: ACLs end with an implicit "deny all"—always add "permit ip any any" if needed
2. **Order Matters**: Rules are processed top-to-bottom; most specific rules first
3. **Document Everything**: Use descriptive names and comments
4. **Test Before Deployment**: Verify ACLs in a lab environment
5. **Regular Audits**: Review ACLs quarterly to remove obsolete rules
6. **Log Denied Traffic**: Add "log" keyword to track security events

---

## Real-World Example: PCGG Network Design

### Scenario

The Presidential Commission on Good Government (PCGG) has:
- **Main Office**: 5 floors, 200 employees
- **Departments**: Executive, HR, Finance, Legal, Operations, IT
- **Requirements**: 
  - Secure separation between departments
  - Guest WiFi for visitors
  - High availability for critical systems
  - Centralized server room
  - IP phones and security cameras

### Network Architecture

```
                    INTERNET
                       │
                  ┌────┴────┐
                  │ Firewall│
                  └────┬────┘
                       │
        ┌──────────────┴──────────────┐
        │      CORE LAYER              │
        │  Core Switch 1  Core Switch 2│
        │  (Redundant pair with 40G)   │
        └──┬────────────────────────┬──┘
           │                        │
    ┌──────┴──────┐          ┌──────┴──────┐
    │ DISTRIBUTION│          │ DISTRIBUTION│
    │  Switch 1   │          │  Switch 2   │
    │ (L3, 10G)   │          │ (L3, 10G)   │
    └──┬──┬──┬───┘          └───┬──┬──┬───┘
       │  │  │                  │  │  │
    ┌──┴┐ │  └──────┬───────────┘  │  └──┐
    │    │         │                │     │
┌───┴┐ ┌─┴──┐  ┌───┴───┐  ┌────┐ ┌─┴──┐ ┌┴────┐
│Floor│ │Floor│ │Server │  │WiFi│ │VOIP│ │Cams │
│1-2  │ │3-5  │ │ Room  │  │ APs│ │    │ │     │
│Access│ │Access│ │Access│  │    │ │    │ │     │
└─────┘ └─────┘ └───────┘  └────┘ └────┘ └─────┘
  ACCESS LAYER SWITCHES (1 Gbps to users)
```

### Floor-by-Floor Breakdown

#### **Floor 1: Executive & Reception**
- **Access Switch**: 48-port PoE+ switch
- **VLANs**: Executives (20), Guest (80), VOIP (120)
- **Devices**: 30 PCs, 10 IP phones, 5 WiFi APs, reception desk
- **Security**: ACL restricts guest access to Internet only

#### **Floor 2: HR & Finance**
- **Access Switch**: 48-port PoE+ switch
- **VLANs**: HR (30), Finance (40), VOIP (120), Printers (110)
- **Devices**: 40 PCs, 15 IP phones, 3 printers
- **Security**: Strict ACLs prevent cross-department access

#### **Floor 3: Legal Affairs**
- **Access Switch**: 24-port switch
- **VLANs**: Legal (50), VOIP (120)
- **Devices**: 25 PCs, 10 IP phones
- **Security**: Isolated from other departments

#### **Floor 4: Operations**
- **Access Switch**: 48-port switch
- **VLANs**: Operations (60), VOIP (120), Printers (110)
- **Devices**: 50 PCs, 20 IP phones, 5 printers
- **Security**: Standard access policies

#### **Floor 5: IT Department**
- **Access Switch**: 24-port switch
- **VLANs**: IT (70), Management (10), VOIP (120)
- **Devices**: 15 PCs, 5 IP phones, network monitoring station
- **Security**: Full access to management VLAN

#### **Basement: Server Room & Infrastructure**
- **Access Switch**: 48-port 10G switch
- **VLANs**: Servers (90), DMZ (100), Management (10), Security (130)
- **Devices**: 
  - Application servers (HRIS, email, file servers)
  - Database servers
  - Backup systems
  - Security camera NVR
  - UPS systems
- **Security**: Multiple ACLs protect critical systems

---

## Best Practices

### 1. Scalability

**Design for Growth:**
- Use modular switches that can be stacked or expanded
- Reserve IP address space for future VLANs
- Plan for 30-50% capacity overhead
- Use scalable routing protocols (OSPF, EIGRP)

**PCGG Example:**
```
Current: 200 employees, 10 VLANs
Plan for: 300 employees, 15 VLANs
Reserve: 10.0.0.0/16 address space (65,536 addresses)
```

### 2. Redundancy

**Eliminate Single Points of Failure:**

| Layer | Redundancy Strategy |
|-------|-------------------|
| **Core** | Dual core switches with redundant 40G links |
| **Distribution** | Dual distribution switches per building/floor group |
| **Access** | Dual uplinks to different distribution switches |
| **Power** | Redundant power supplies, UPS backup |
| **Internet** | Dual ISP connections with BGP failover |

**Configuration Example:**
```cisco
! HSRP for gateway redundancy on Distribution Layer
interface Vlan30
 ip address 10.0.30.2 255.255.255.0
 standby 1 ip 10.0.30.1
 standby 1 priority 110
 standby 1 preempt

! On backup distribution switch
interface Vlan30
 ip address 10.0.30.3 255.255.255.0
 standby 1 ip 10.0.30.1
 standby 1 priority 100
```

### 3. Security

**Defense in Depth:**

1. **Physical Security**
   - Lock server rooms and network closets
   - Badge access for IT areas
   - Security cameras in critical areas

2. **Access Layer Security**
   - Port security (limit MAC addresses)
   - DHCP snooping
   - Dynamic ARP inspection
   - 802.1X authentication (optional)

3. **Distribution Layer Security**
   - ACLs between VLANs
   - Private VLANs for server isolation
   - Rate limiting to prevent DoS

4. **Core Layer Security**
   - Firewall at Internet edge
   - IPS/IDS for threat detection
   - VPN for remote access

5. **Management Security**
   - Separate management VLAN
   - SSH only (disable Telnet)
   - TACACS+ or RADIUS for authentication
   - SNMP v3 for monitoring
   - Syslog for audit trails

**Security Checklist for PCGG:**
```
☑ Management VLAN isolated (VLAN 10)
☑ Guest network isolated from internal resources
☑ HR and Finance VLANs protected with ACLs
☑ Server VLAN has strict access controls
☑ All switches have strong passwords
☑ SSH enabled, Telnet disabled
☑ Port security enabled on access ports
☑ DHCP snooping enabled
☑ Unused ports disabled
☑ Regular firmware updates scheduled
```

### 4. Performance Optimization

**QoS (Quality of Service) Configuration:**

```cisco
! Prioritize voice traffic (VOIP)
class-map match-all VOICE
 match ip dscp ef

! Prioritize critical applications
class-map match-all CRITICAL
 match ip dscp af41

! Policy map
policy-map QOS_POLICY
 class VOICE
  priority percent 30
 class CRITICAL
  bandwidth percent 40
 class class-default
  fair-queue

! Apply to interfaces
interface range GigabitEthernet0/1-48
 service-policy output QOS_POLICY
```

### 5. Documentation

**Essential Documentation:**
- Network topology diagrams
- VLAN assignments and IP schemes
- ACL policies and justifications
- Device configurations (backed up regularly)
- Change management logs
- Contact information for vendors

### 6. Monitoring and Maintenance

**Implement Monitoring:**
- **SNMP**: Monitor device health, bandwidth usage
- **Syslog**: Centralized logging for security events
- **NetFlow**: Analyze traffic patterns
- **Alerts**: Email/SMS for critical events

**Regular Maintenance:**
- Weekly: Review logs for security events
- Monthly: Verify backups, test failover
- Quarterly: Review and update ACLs
- Annually: Firmware updates, capacity planning

---

## Implementation Roadmap for PCGG

### Phase 1: Planning (Weeks 1-2)
- [ ] Conduct network assessment
- [ ] Design VLAN structure
- [ ] Plan IP addressing scheme
- [ ] Define ACL policies
- [ ] Order equipment

### Phase 2: Core Layer (Weeks 3-4)
- [ ] Install core switches
- [ ] Configure redundancy (HSRP/VRRP)
- [ ] Set up routing protocols
- [ ] Test failover

### Phase 3: Distribution Layer (Weeks 5-6)
- [ ] Install distribution switches
- [ ] Configure VLANs and inter-VLAN routing
- [ ] Implement ACLs
- [ ] Connect to core layer

### Phase 4: Access Layer (Weeks 7-10)
- [ ] Install access switches floor by floor
- [ ] Configure VLANs and port security
- [ ] Deploy WiFi access points
- [ ] Migrate users gradually

### Phase 5: Testing & Optimization (Weeks 11-12)
- [ ] Test all VLANs and ACLs
- [ ] Verify redundancy and failover
- [ ] Performance testing
- [ ] Security audit
- [ ] User training

### Phase 6: Go-Live & Support (Week 13+)
- [ ] Final cutover
- [ ] 24/7 monitoring for first week
- [ ] Address any issues
- [ ] Document lessons learned

---

## Troubleshooting Common Issues

### Issue 1: Users Can't Access Resources in Another VLAN

**Symptoms**: PC in HR VLAN can't reach server in Server VLAN

**Troubleshooting Steps:**
1. Verify VLAN configuration on access switch
2. Check trunk configuration between access and distribution
3. Verify SVI (VLAN interface) exists on distribution switch
4. Check routing table: `show ip route`
5. Review ACLs: `show ip access-lists`
6. Test with ping and traceroute

### Issue 2: Slow Network Performance

**Symptoms**: Users complain about slow file transfers

**Troubleshooting Steps:**
1. Check interface errors: `show interface`
2. Verify duplex/speed settings (should be auto or 1000/full)
3. Check for broadcast storms: `show interface counters`
4. Review bandwidth utilization
5. Check for spanning tree loops
6. Verify QoS policies are applied

### Issue 3: Intermittent Connectivity

**Symptoms**: Users lose connection randomly

**Troubleshooting Steps:**
1. Check for duplicate IP addresses
2. Verify DHCP server is responding
3. Check spanning tree topology: `show spanning-tree`
4. Review logs for port flapping
5. Test cable integrity
6. Check for power issues (PoE budget)

---

## Conclusion

The three-layer network architecture provides PCGG with:

✅ **Scalability**: Easy to add new departments and users  
✅ **Security**: VLANs and ACLs protect sensitive data  
✅ **Redundancy**: No single point of failure  
✅ **Performance**: Optimized traffic flow  
✅ **Manageability**: Clear hierarchy simplifies troubleshooting  

By following this guide and implementing best practices, PCGG will have a robust, secure, and scalable network infrastructure that supports current operations and future growth.

---

## Additional Resources

- **Cisco Three-Layer Hierarchical Model**: [Cisco Design Guide](https://www.cisco.com/c/en/us/td/docs/solutions/Enterprise/Campus/HA_campus_DG/hacampusdg.html)
- **VLAN Best Practices**: [Cisco VLAN Configuration Guide](https://www.cisco.com/c/en/us/support/docs/lan-switching/vlan/10023-3.html)
- **ACL Configuration**: [Cisco ACL Guide](https://www.cisco.com/c/en/us/support/docs/security/ios-firewall/23602-confaccesslists.html)
- **Network Security**: [NIST Cybersecurity Framework](https://www.nist.gov/cyberframework)

---

**Document Version**: 1.0  
**Last Updated**: May 6, 2026  
**Prepared for**: Presidential Commission on Good Government (PCGG)  
**Prepared by**: Network Engineering Team
