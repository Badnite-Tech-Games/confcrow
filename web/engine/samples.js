/* Small made-up files with a few mistakes in them, to try the app without opening anything. */
export const SAMPLES = [
  {
    name: '01-netcfg.yaml',
    text: `network:
    version: 2
    renderer: networkd
    ethernets:
        enp3s0:
            dhcp4: no
            addresses:
                - 192.168.1.50
            gateway4: 192.168.1.1
            nameservers: {addresses: [1.1.1.1, 9.9.9.9]}
`,
  },
  {
    name: 'nginx.conf',
    text: `server {
listen 80;
    server_name example.test;
      server_tokens on;
  location / {
root /var/www/html
        index index.html;
  }
location /files/ {
  autoindex on;
}
}
`,
  },
  {
    name: 'sshd_config',
    text: `Port    22
PermitRootLogin yes
PasswordAuthentication=yes
  X11Forwarding   yes
PermitRootLogin no
Subsystem sftp /usr/lib/openssh/sftp-server
Match User backup
PasswordAuthentication no
`,
  },
  {
    name: 'docker-compose.yml',
    text: `version: "3.8"
services:
   web:
      image: nginx
      ports:
         - 8080:80
      volumes: [/var/run/docker.sock:/var/run/docker.sock]
   db:
      image: postgres:17
      restart: unless-stopped
      environment:
         POSTGRES_PASSWORD: example-only
`,
  },
  {
    name: 'fstab',
    text: `# /etc/fstab
UUID=1234-ABCD /boot/efi vfat umask=0077 0 1
UUID=9f1c0a52-7d2e-4a6b-9a3e-2b1f6c0d8e11 / ext4 defaults 0 1
/dev/sdb1 /mnt/data ext4 defaults 0 2
192.168.1.20:/share /mnt/share nfs defaults 0 0
`,
  },
  {
    name: 'settings.json',
    text: `{"name":"demo","ports":[80,443],
  "tls":{"enabled":true,"versions":["1.2","1.3"]},"workers":4}
`,
  },
];
