# Deploy SWARNA on an Oracle Always Free VM (Ubuntu)

Demo data only for the judges: do not copy the counter's live records or signing key to the server.

1. Create an Oracle Cloud account and an Always Free Ubuntu VM. Open ports 80 and 443 in its security list.
2. Get a free subdomain at duckdns.org and point it at the VM's public IP.
3. On the VM (ssh in):
   sudo apt update && sudo apt install -y caddy
   curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash - && sudo apt install -y nodejs git
   sudo useradd -r -m swarna; sudo mkdir -p /var/lib/swarna && sudo chown swarna /var/lib/swarna
   sudo git clone https://github.com/channallikrishnasai/svarna.git /opt/swarna
   cd /opt/swarna && sudo npm ci --omit=dev
4. Create /opt/swarna/.env with PUBLIC_URL=https://<your-name>.duckdns.org (the address phones open from QR codes),
   GEMINI_API_KEY, GEMINI_SPEECH_API_KEY and LENDER_KEY (typed on the VM, never committed).
5. Install the service and the proxy:
   sudo cp deploy/swarna.service /etc/systemd/system/ && sudo systemctl enable --now swarna
   sudo cp deploy/Caddyfile /etc/caddy/Caddyfile && sudo systemctl reload caddy
6. Open https://<your-name>.duckdns.org/ in a browser. The padlock should show a valid certificate.
7. From any computer with this repository, check the live deployment end to end:
   node scripts/check-deploy.mjs https://<your-name>.duckdns.org
   It checks the certificate, the HTTP-to-HTTPS redirect, the security headers, that QR links use the public
   HTTPS address, and that the live connection works over WSS (and is refused over plain WS). With
   SWARNA_USER and SWARNA_PASS set it also signs in once to check the session cookie is Secure.
   Every line must say PASS.

Known limits: the Oracle free VM can be reclaimed when idle, and the free Arm capacity may be unavailable for a while. Backups on the VM are not off-device.
