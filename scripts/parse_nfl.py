import re,sys,json,os,html
D=sys.argv[1]
def toks(fn):
    t=open(os.path.join(D,fn),encoding='utf-8',errors='ignore').read()
    t=re.sub(r'<script.*?</script>|<style.*?</style>','',t,flags=re.S)
    t=re.sub(r'<[^>]+>','\x00',t)
    out=[html.unescape(x).strip() for x in t.split('\x00')]
    out=[x for x in out if x and x not in (',','&nbsp;','\xa0')]
    i=out.index('Stories'); return out[i+1:]
res={}
for y in range(2015,2026):
    r={}
    # owners
    o=toks(f'{y}-owners.html'); i=o.index('Last Activity')+1; owners={}
    j=i
    while j<len(o) and not o[j].startswith('Commissioner'):
        team=o[j]; mgr=o[j+1]; k=j+2; co=None
        if not re.match(r'^\d+$',o[k]): co=o[k]; k+=1
        owners[team]={'mgr':mgr,'co':co,'waiver':int(o[k]),'moves':int(o[k+1]),'trades':int(o[k+2])}
        j=k+4
    r['owners']=owners
    # final standings
    f=toks(f'{y}-standings-final.html'); places={}
    for k,x in enumerate(f):
        m=re.match(r'^(\d+)(st|nd|rd|th) Place$',x)
        if m: places[f[k+1]]=int(m.group(1))
    r['final']=places
    # playoffs
    games=[]
    for kind in ['playoffs','playoffs-consolation']:
        p=toks(f'{y}-{kind}.html'); wk=None; k=0
        while k<len(p):
            x=p[k]
            if re.match(r'^Week \d+$',x) and k+1<len(p) and not re.match(r'^Week \d+$',p[k+1]): wk=int(x.split()[1])
            if wk and re.match(r'^\((\d+)\)$',x) and k>0 and not re.match(r'^\(\d+\)$',p[k-1]):
                rnd=p[k-1]
                s1=int(x[1:-1]); t1=p[k+1]; v1=p[k+2]
                num=lambda v: re.match(r'^[\d,]+\.\d+$',v)
                if not num(v1) or not re.match(r'^\(\d+\)$',p[k+3]) or not num(p[k+5]): k+=2; continue
                s2=int(p[k+3][1:-1]); t2=p[k+4]; v2=p[k+5]
                games.append({'kind':'champ' if kind=='playoffs' else 'consolation','week':wk,'round':rnd,'s1':s1,'t1':t1,'p1':float(v1.replace(',','')),'s2':s2,'t2':t2,'p2':float(v2.replace(',',''))})
                k+=6; continue
            k+=1
    r['games']=games
    # draft round 1
    d=toks(f'{y}-draftresults.html'); i=d.index('Round 1',d.index('Round 1: Players Drafted in Order')+1)+1; picks=[]
    k=i
    while k<len(d) and re.match(r'^\d+\.$',d[k]):
        n=int(d[k][:-1]); pl=d[k+1]; pos=d[k+2]; k+=3
        while d[k]!='To': k+=1
        team=d[k+1]; picks.append({'pick':n,'player':pl,'pos':pos,'team':team}); k+=2
        while k<len(d) and not re.match(r'^\d+\.$',d[k]) and len(picks)<len(owners): k+=1
    r['draft_r1']=picks
    sr=toks(f'{y}-standings-regular.html'); i=sr.index('Against')+1; reg=[]
    k=i
    while k<len(sr)-3:
        if re.match(r'^\d+-\d+-\d+$',sr[k+1]) if k+1<len(sr) else False:
            team=sr[k]; w,l,t=map(int,sr[k+1].split('-'))
            # find PF/PA: next two numeric-with-decimal tokens
            nums=[]; j=k+2
            while len(nums)<2: 
                if re.match(r'^[\d,]+\.\d+$',sr[j]): nums.append(float(sr[j].replace(',','')))
                j+=1
            reg.append({'team':team,'w':w,'l':l,'t':t,'pf':nums[0],'pa':nums[1],'rank':len(reg)+1}); k=j; continue
        k+=1
    r['regular']=reg
    res[y]=r
json.dump(res,open(sys.argv[2],'w'),indent=1)
for y,r in res.items():
    champ=[t for t,p in r['final'].items() if p==1]
    print(y,'owners',len(r['owners']),'final',len(r['final']),'champ',champ,[r['owners'].get(c,{}).get('mgr') for c in champ],'games',len(r['games']),'r1',len(r['draft_r1']))
