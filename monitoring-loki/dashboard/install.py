from pathlib import Path
import shutil
p=Path('/opt/dcomp/monitoring/docker-compose.yml')
s=p.read_text()
old='      - ./grafana/provisioning/weather-loki.yaml:/etc/grafana/provisioning/datasources/weather-loki.yaml:ro'
new=old+'\n      - ./grafana/provisioning/weather-dashboard.yaml:/etc/grafana/provisioning/dashboards/weather-dashboard.yaml:ro\n      - ./grafana/weather-dashboards:/etc/grafana/weather-dashboards:ro'
if new not in s:
    if s.count(old)!=1: raise SystemExit('Existing Loki mount not found; no changes made')
    shutil.copy2(p, str(p)+'.before-weather-dashboard')
    p.write_text(s.replace(old,new))
