import json
import os
import subprocess

data = json.loads(subprocess.check_output(['docker', 'inspect', 'happ-vpn-test']))[0]
print('Created:', data['Created'])
print('Image:', data['Config']['Image'])
print('Command:', data['Config']['Cmd'])
print('Labels:', data['Config'].get('Labels'))
print('Mounts:', [(item.get('Type'), item.get('Source'), item.get('Destination')) for item in data['Mounts']])
print('Networks:', list(data['NetworkSettings']['Networks']))
print('Port bindings:', data['HostConfig']['PortBindings'])
for root in ('/opt/dcomp', '/opt', '/etc', '/root', '/tmp'):
    try:
        names = [name for name in os.listdir(root) if any(word in name.lower() for word in ('happ', 'xray', 'vpn'))]
        print(root, 'matching names:', names)
    except PermissionError:
        pass
print('Matching services:')
subprocess.run(['systemctl', 'list-unit-files', '--no-legend', '--no-pager', '*xray*', '*happ*', '*vpn*'], check=False)
for root, dirs, files in os.walk('/opt/happ-vpn-test'):
    print('VPN directory:', root, 'directories:', dirs, 'files:', files)
for filename in ('/tmp/happ-vpn-setup.sh',):
    if os.path.isfile(filename):
        text = open(filename, encoding='utf-8').read().lower()
        print('Setup mentions firewall/service commands:', {word: word in text for word in ('ufw', 'iptables', 'nft ', 'firewall-cmd', 'systemctl', 'crontab', 'docker network', 'docker volume')})
