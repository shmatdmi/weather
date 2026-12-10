import sqlite3
con=sqlite3.connect('file:/opt/dcomp/monitoring/grafana/data/grafana.db?mode=ro',uri=True)
print(con.execute('select uid,title from dashboard where uid=?',('weather-logs',)).fetchall())
