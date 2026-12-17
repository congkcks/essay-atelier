#!/usr/bin/env python3
"""Idempotent SQLite import. Each record is preserved as JSON; common fields indexed."""
import argparse,json,pathlib,sqlite3
from validate import validate, ROOT
def main():
    p=argparse.ArgumentParser();p.add_argument('--db',type=pathlib.Path,default=pathlib.Path('ielts.sqlite'));p.add_argument('--include-dictionary',action='store_true');p.add_argument('--root',type=pathlib.Path,default=ROOT);a=p.parse_args()
    validate(a.root);m=json.loads((a.root/'manifest.json').read_text())
    con=sqlite3.connect(a.db)
    with con:
        con.executescript("""
        CREATE TABLE IF NOT EXISTS records (
            id TEXT PRIMARY KEY, type TEXT NOT NULL, source_id TEXT NOT NULL,
            license TEXT NOT NULL, level TEXT, topic TEXT, task INTEGER,
            split TEXT, category TEXT, prompt_id TEXT, reference_candidate INTEGER,
            payload TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS records_type ON records(type);
        CREATE INDEX IF NOT EXISTS records_level ON records(level);
        CREATE INDEX IF NOT EXISTS records_topic ON records(topic);
        CREATE INDEX IF NOT EXISTS records_prompt ON records(prompt_id);
        CREATE INDEX IF NOT EXISTS records_category ON records(category);
        CREATE INDEX IF NOT EXISTS records_source ON records(source_id);
        """)
        n=0
        for f in m['files']:
            if f['optional_reference'] and not a.include_dictionary:continue
            rows=json.loads((a.root/f['path']).read_text(encoding='utf8'))
            con.executemany("""INSERT OR REPLACE INTO records VALUES (?,?,?,?,?,?,?,?,?,?,?,?)""",[
                (r['id'],r['type'],r['source_id'],r['license'],r.get('level'),r.get('topic'),r.get('task'),r.get('split'),r.get('category'),r.get('prompt_id'),r.get('reference_candidate'),json.dumps(r,ensure_ascii=False)) for r in rows])
            n+=len(rows)
    print(json.dumps({'imported_or_updated':n,'total_rows_in_db':con.execute('select count(*) from records').fetchone()[0],'database':str(a.db)},indent=2));con.close()
if __name__=='__main__':main()
