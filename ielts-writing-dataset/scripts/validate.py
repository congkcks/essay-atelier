#!/usr/bin/env python3
"""Validate hashes, counts, required fields, IDs, foreign keys, answers and Task 1 figures."""
import argparse, collections, hashlib, json, pathlib, math, re, sys
ROOT=pathlib.Path(__file__).resolve().parents[1]
def load(p):return json.loads(p.read_text(encoding='utf-8'))
def require(test,msg):
    if not test: raise ValueError(msg)
def validate(root=ROOT, full_schema=False):
    root=pathlib.Path(root);m=load(root/'manifest.json');sources=load(root/'sources.json');schema=load(root/'schema.json')
    validate_record=None
    if full_schema:
        from jsonschema import Draft202012Validator
        Draft202012Validator.check_schema(schema)
        validate_record=Draft202012Validator(schema).validate
    ids={};essays=[];counts=collections.Counter();n=0;core=0
    for f in m['files']:
        path=root/f['path'];require(hashlib.sha256(path.read_bytes()).hexdigest()==f['sha256'],f"checksum: {path}")
        rows=load(path);require(isinstance(rows,list) and len(rows)==f['records'],f"count: {path}")
        fs=collections.Counter()
        for r in rows:
            rid=r['id'];typ=r['type'];src=r['source_id']
            require(re.fullmatch(r'[a-z_]+_[0-9a-f]{20}',rid) is not None,rid)
            require(rid not in ids,'duplicate id: '+rid);ids[rid]=r
            require(typ==f['type'],'type: '+rid)
            require(src in sources and sources[src]['status']=='included' and r['license']==sources[src]['license'],'source/license: '+rid)
            if validate_record:validate_record(r)
            # stdlib required fields/type check for each variant
            for condition in schema['allOf']:
                if typ==condition['if']['properties']['type']['const']:
                    for field in condition['then']['required']:require(field in r,rid+' missing '+field)
            if typ=='grammar_exercise':require(r['answer'] in r['options'] and len(set(r['options']))==len(r['options']),'options: '+rid)
            if typ=='error_correction':require(r['incorrect'].strip().casefold()!=r['correct'].strip().casefold(),'unchanged: '+rid)
            if typ=='writing_prompt':
                require((r['min_words'],r['time_limit_minutes'])==((150,20) if r['task']==1 else (250,40)),'task limits: '+rid)
                fig=r.get('figure')
                if r['task']==1 and r['exam_module']=='academic':require(fig is not None,'missing figure: '+rid)
                if fig:
                    if 'image_path' in fig:require((root/fig['image_path']).is_file(),'missing asset: '+rid)
                    elif fig['kind']=='process':require(len(fig['steps'])>=3,'process: '+rid)
                    else:
                        require(all(len(s['values'])==len(fig['labels']) for s in fig['series']),'series: '+rid)
                        if fig['kind']=='pie':
                            require(all(math.isclose(sum(s['values'][i] for s in fig['series']),100) for i in range(len(fig['labels']))),'pie: '+rid)
            if typ=='essay':
                essays.append(r);require(not r['human_verified'] and r['score_origin']=='llm_judgment','score origin: '+rid)
                require(math.isclose(sum(r['criterion_scores'].values())/4,r['criterion_mean']),'mean: '+rid)
            if typ in ('translation','paraphrase'):require(bool(r['accepted_answers']),'answers: '+rid)
            fs[src]+=1;counts[src]+=1;n+=1;core+=not f['optional_reference']
        require(dict(fs)==f['sources'],'per-file source counts: '+str(path))
    for e in essays:
        q=ids.get(e['prompt_id'])
        require(q is not None and q['type']=='writing_prompt' and q['task']==2 and q['prompt']==e['prompt'],'essay prompt link: '+e['id'])
        require(q.get('split')==e['split'],'split leak: '+e['id'])
    require(n==m['total_records'] and core==m['core_records'] and dict(counts)==m['source_counts'],'manifest totals')
    return {'status':'pass','records':n,'core_records':core,'files':len(m['files']),'essay_prompt_links':len(essays),'json_schema_validated':full_schema}
if __name__=='__main__':
    ap=argparse.ArgumentParser();ap.add_argument('--root',type=pathlib.Path,default=ROOT);ap.add_argument('--full-schema',action='store_true')
    args=ap.parse_args();print(json.dumps(validate(args.root,args.full_schema),indent=2))
