#!/usr/bin/env bash
# HEMA CRM — first-boot hardening for a fresh Contabo VPS (Ubuntu 24.04). security.md §9.1
#
# Run as root ONCE, from the Contabo console or the first SSH session:
#   ADMIN_PUBKEY="ssh-ed25519 AAAA... you@laptop" ADMIN_IP="203.0.113.7" bash harden.sh
#
# ADMIN_IP may be omitted to allow SSH from anywhere (key-only + fail2ban still apply).
# Keep your current session open and test a NEW ssh session as `deploy` before closing it.
set -euo pipefail

: "${ADMIN_PUBKEY:?set ADMIN_PUBKEY to your SSH public key}"
ADMIN_IP="${ADMIN_IP:-}"
DEPLOY_USER="${DEPLOY_USER:-deploy}"
SSH_PORT="${SSH_PORT:-22}"

[ "$(id -u)" -eq 0 ] || { echo "run as root" >&2; exit 1; }
grep -q 'VERSION_ID="24.04"' /etc/os-release || echo "warning: tested on Ubuntu 24.04 only" >&2
case "$ADMIN_PUBKEY" in ssh-ed25519\ *|ssh-rsa\ *|ecdsa-sha2-*) ;; *) echo "ADMIN_PUBKEY does not look like an SSH public key" >&2; exit 1;; esac

export DEBIAN_FRONTEND=noninteractive

echo "==> packages"
apt-get update -q
apt-get -yq upgrade
apt-get -yq install ca-certificates curl gnupg ufw fail2ban unattended-upgrades \
  apt-listchanges needrestart zstd age rclone jq

echo "==> timezone & time sync (stored data is UTC; UI shows Asia/Jakarta)"
timedatectl set-timezone UTC
systemctl enable --now systemd-timesyncd

echo "==> deploy user with SSH key"
id "$DEPLOY_USER" >/dev/null 2>&1 || adduser --disabled-password --gecos "" "$DEPLOY_USER"
usermod -aG sudo "$DEPLOY_USER"
install -d -m 700 -o "$DEPLOY_USER" -g "$DEPLOY_USER" "/home/$DEPLOY_USER/.ssh"
touch "/home/$DEPLOY_USER/.ssh/authorized_keys"
grep -qxF "$ADMIN_PUBKEY" "/home/$DEPLOY_USER/.ssh/authorized_keys" || echo "$ADMIN_PUBKEY" >> "/home/$DEPLOY_USER/.ssh/authorized_keys"
chown "$DEPLOY_USER:$DEPLOY_USER" "/home/$DEPLOY_USER/.ssh/authorized_keys"
chmod 600 "/home/$DEPLOY_USER/.ssh/authorized_keys"
# sudo still asks for a password: set one now so sudo works without root login.
if ! passwd -S "$DEPLOY_USER" | grep -q ' P '; then
  echo "Set a sudo password for $DEPLOY_USER:"; passwd "$DEPLOY_USER"
fi

echo "==> sshd: key-only, no root, only $DEPLOY_USER"
cat > /etc/ssh/sshd_config.d/10-hema-hardening.conf <<EOF
Port $SSH_PORT
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
PubkeyAuthentication yes
AuthenticationMethods publickey
AllowUsers $DEPLOY_USER
MaxAuthTries 3
LoginGraceTime 30
X11Forwarding no
AllowAgentForwarding no
AllowTcpForwarding no
ClientAliveInterval 300
ClientAliveCountMax 2
EOF
sshd -t
# Ubuntu 24.04 uses socket activation: a port change needs the socket restarted.
systemctl daemon-reload
if systemctl is-active --quiet ssh.socket; then systemctl restart ssh.socket; fi
systemctl restart ssh
sleep 1
ss -tlnp | grep -q ":$SSH_PORT " || { echo "sshd is not listening on $SSH_PORT — aborting before firewall changes" >&2; exit 1; }

echo "==> firewall: deny all inbound except SSH (WireGuard 51820/udp is opened in Fase 3, not now)"
ufw --force reset >/dev/null
ufw default deny incoming
ufw default allow outgoing
if [ -n "$ADMIN_IP" ]; then
  ufw allow from "$ADMIN_IP" to any port "$SSH_PORT" proto tcp comment 'ssh admin'
else
  ufw limit "$SSH_PORT"/tcp comment 'ssh (rate limited)'
fi
ufw --force enable
# No 80/443: web traffic arrives through the Cloudflare Tunnel (outbound connection).

echo "==> fail2ban for sshd"
cat > /etc/fail2ban/jail.d/sshd.local <<EOF
[sshd]
enabled = true
port = $SSH_PORT
maxretry = 4
findtime = 10m
bantime = 1h
EOF
systemctl enable --now fail2ban
systemctl restart fail2ban

echo "==> automatic security updates"
cat > /etc/apt/apt.conf.d/20auto-upgrades <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
APT::Periodic::AutocleanInterval "7";
EOF
sed -i 's|^//\?\s*Unattended-Upgrade::Automatic-Reboot .*|Unattended-Upgrade::Automatic-Reboot "true";|' /etc/apt/apt.conf.d/50unattended-upgrades
grep -q 'Automatic-Reboot-Time' /etc/apt/apt.conf.d/50unattended-upgrades || \
  echo 'Unattended-Upgrade::Automatic-Reboot-Time "19:30";' >> /etc/apt/apt.conf.d/50unattended-upgrades  # 02:30 WIB

echo "==> kernel / network hardening"
cat > /etc/sysctl.d/90-hema.conf <<'EOF'
net.ipv4.conf.all.rp_filter = 1
net.ipv4.conf.default.rp_filter = 1
net.ipv4.conf.all.accept_redirects = 0
net.ipv6.conf.all.accept_redirects = 0
net.ipv4.conf.all.send_redirects = 0
net.ipv4.conf.all.accept_source_route = 0
net.ipv4.tcp_syncookies = 1
net.ipv4.icmp_echo_ignore_broadcasts = 1
kernel.kptr_restrict = 2
kernel.dmesg_restrict = 1
fs.protected_hardlinks = 1
fs.protected_symlinks = 1
EOF
sysctl --system >/dev/null

echo "==> swap (2 GB) so a memory spike does not kill postgres"
if ! swapon --show | grep -q /swapfile; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
  echo 'vm.swappiness = 10' > /etc/sysctl.d/91-swap.conf && sysctl -p /etc/sysctl.d/91-swap.conf >/dev/null
fi

echo "==> Docker Engine (official repo)"
if ! command -v docker >/dev/null; then
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
    > /etc/apt/sources.list.d/docker.list
  apt-get update -q
  apt-get -yq install docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi
# Docker writes its own iptables rules and can bypass ufw for PUBLISHED ports.
# docker-compose.prod.yml publishes no ports; keep it that way.
cat > /etc/docker/daemon.json <<'EOF'
{
  "log-driver": "json-file",
  "log-opts": { "max-size": "10m", "max-file": "5" },
  "live-restore": true,
  "no-new-privileges": true,
  "userland-proxy": false
}
EOF
systemctl restart docker
usermod -aG docker "$DEPLOY_USER"

echo "==> app directory"
install -d -m 750 -o "$DEPLOY_USER" -g "$DEPLOY_USER" /opt/hema-crm
install -d -m 700 -o root -g root /etc/hema

cat <<EOF

Hardening done.
NEXT (do not close this session yet):
  1. From your laptop: ssh -p $SSH_PORT $DEPLOY_USER@<server-ip>   -> must work
  2. ssh root@<server-ip>                                           -> must be refused
  3. Continue with docs/ops/deploy.md
EOF
