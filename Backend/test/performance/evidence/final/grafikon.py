from pathlib import Path
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
import numpy as np,pandas as pd
from matplotlib.ticker import FuncFormatter
import json
d=Path(__file__).resolve().parent
out=d/'abrak';out.mkdir(exist_ok=True)
def load(k):return pd.read_csv(d/'adat'/(k+'.csv'))
def write(fig,k):
 for fmt in ['png','svg']:fig.savefig(out/(k+'.'+fmt),dpi=320,facecolor='white')
 plt.close(fig)
plt.rcParams.update({'font.family':'DejaVu Sans','font.size':10,'axes.spines.top':False,'axes.spines.right':False,'axes.spines.left':False,'axes.edgecolor':'#9aafbf','axes.labelcolor':'#18394A','axes.titleweight':'bold','axes.titlepad':14,'axes.titlesize':13,'legend.fontsize':9,'legend.frameon':False,'xtick.color':'#193848','ytick.color':'#193848','text.color':'#122f42','svg.fonttype':'none'})
cols=['#164870','#bb561f','#087467']
labels=['A · Közvetlen','B · Redis','C · Redis + LRU']
def axnew(title,unit,sz=(7.4,3.8)):
 fig,ax=plt.subplots(figsize=sz)
 fig.subplots_adjust(left=.125,bottom=.16,top=.75,right=.975)
 ax.grid(axis='y',color='#DBE5EB',lw=.8)
 ax.set_axisbelow(True)
 ax.set_ylabel(unit)
 ax.yaxis.set_major_formatter(FuncFormatter(lambda x,pos:f'{x:g}'.replace('.',',')))
 ax.tick_params(length=0,pad=6)
 if title:fig.text(.03,.93,title,va='top',weight='bold',fontsize=13)
 return fig,ax
def legend(ax,n=3):ax.legend(loc='lower left',bbox_to_anchor=(-.055,1.005),ncol=n,columnspacing=1.6,borderpad=.15)
def bar(k,title,unit,ticks,values,dec=1):
 fig,ax=axnew(title,unit,(6.75,3.6))
 x=np.arange(len(ticks));height=0
 for i,v in enumerate(values):
  b=ax.bar(x+(i-1)*.254,v,.235,color=cols[i],label=labels[i])
  height=max(height,max(v))
  ax.bar_label(b,labels=[f'{p:.{dec}f}'.replace('.',',') for p in v],padding=3,fontsize=8.5)
 ax.set_xticks(x,ticks);ax.set_ylim(0,height*1.22);legend(ax);write(fig,k)
pool=load('egyesitett')
p=pool[(pool.profile=='P1')&(pool.endpoint!='all')]
bar('p95','Száz kliens · végpontonkénti p95','Válaszidő (ms)',['Terméklista','Oldalak','Komponensek'],[p[p['mode']==m].p95 for m in 'ABC'])
ep=load('vegpont')
sel=ep[ep.run.str.startswith('P1-')&(ep.endpoint==0)]
fig,ax=axnew('Terméklista · ismétlésenkénti p95','Válaszidő (ms)',(6.75,3.34))
for i,m in enumerate('ABC'):
 g=sel[sel['mode']==m]
 ax.plot(range(1,4),g.p95,marker='os^'[i],color=cols[i],lw=2,label=labels[i])
 for n,v in enumerate(g.p95):ax.annotate(f'{v:.1f}'.replace('.',','),(n+1,v),xytext=(0,7),textcoords='offset points',ha='center',fontsize=8.5)
ax.set_xticks([1,2,3],['1. kör · ABC','2. kör · BCA','3. kör · CAB'])
ax.set_xlim(.7,3.3);ax.set_ylim(0,200);legend(ax);write(fig,'ido')
if not (d/'meres'/'fault.json').exists():quit()
http=load('http');res=load('eroforras')
allr=http.merge(res,on=['run','mode','vu','nodes'])
old=allr[allr.run.str.startswith(('P1-','ramp','stress'))]
def line(key,col,title,unit,frame=old):
 fig,a=axnew(title,unit)
 for i,m in enumerate('ABC'):
  g=frame[frame['mode']==m].groupby('vu')[col].median()
  a.plot(g.index,g.values,color=cols[i],marker='os^'[i],ls=['-','--','-.'][i],linewidth=2,markersize=7,label=labels[i])
 a.set_xticks([10,50,100,250,500]);a.set_xlabel('Virtuális felhasználók száma');a.set_ylim(bottom=0)
 legend(a);write(fig,key)
line('01_valaszido','p95','Olvasási lépcsők · p95','ms')
line('02_keres','rps','Elindított kérések a stabil ablakban','kérés/s')
line('03_cpu','cpu_cores','A közös CPU-keret felhasználása','CPU-mag')
line('04_memoria','api_rss_mib','A kiszolgáló legnagyobb mintázott RSS-e','MiB')
line('05_sql','sql_per_http','Adatbázis-műveletek kérésenként','SQL / HTTP')
line('06_hiba','error_pct','Váratlan hiba a lezárt lépcsőkön','%')
q=pool[(pool.profile=='P1')&(pool.endpoint=='all')]
bar('07_percentilis','P1 · a három végpont együttes eloszlása','ms',['p95','p99','p99,9'],[q[q['mode']==m][['p95','p99','p999']].values[0] for m in 'ABC'])
r=old[old.run.str.startswith('P1-')]
bar('08_redis','Redis-forgalom öt perc alatt · futásátlag','MiB',['Bejövő','Kimenő'],[r[r['mode']==m][['redis_in_mib','redis_out_mib']].mean().values for m in 'ABC'],2)
fig,a=axnew('Találati arány · csak a két tárazott végpont','%')
for i,m in enumerate('BC',1):
 g=r[r['mode']==m]
 a.plot([1,2,3],g.hit_pct,marker='os^'[i],color=cols[i],label=labels[i])
a.set_xticks([1,2,3],['1. ismétlés','2. ismétlés','3. ismétlés']);a.set_ylim(99,100.1);legend(a);write(fig,'09_talalat')
g=allr[allr.run.str.startswith('scale')&~allr.run.str.contains('pin')].groupby('nodes').rps.median()
fig,a=axnew('Skálázási hatékonyság · 100 kliens, azonos gép','RPS / (n × RPS₁) %')
z=a.bar(['Egy példány','Kettő','Négy'],100*g/g.iloc[0]/np.array([1,2,4]),width=.55,color=cols);a.bar_label(z,fmt='%.1f',padding=3);a.set_ylim(0,120);write(fig,'10_skala')
g=load('tartossag')
fig,axes=plt.subplots(3,1,figsize=(8,5.6),sharex=True)
for i,(y,label) in enumerate([('p95','p95 (ms)'),('rps','kérés/s'),('rss_mib','RSS (MiB)')]):
 a=axes[i];a.plot(g.minute,g[y],color=cols[i],lw=1.8);a.set_ylabel(label);a.grid(axis='y',color='#d9e3eb')
axes[2].set_xlabel('Perc');axes[0].set_title('Két kiszolgáló · egyórás vegyes terhelés',loc='left');fig.tight_layout();write(fig,'11_stabilitas')
f=json.load(open(d/'meres'/'fault.json'))
fig,a=axnew('Kész állapot az akadály megszüntetése után','ms',(8,4))
for i in [0,1]:
 vals=[f[k][i] for k in ['afterStall','afterDrop','afterRedis','afterBoth']]
 z=a.bar(np.arange(4)+(.16 if i else -.16),vals,.30,color=cols[2*i],label=str(i+1)+'. példány')
 a.bar_label(z,padding=2)
a.set_ylim(0,195);a.set_xticks(range(4),['SQL-megakadás','SQL-bontás','Redis-szünet','Kettős kiesés']);legend(a);write(fig,'12_helyreallas')
fig,a=axnew('P1 · helyi és hosztolt eredmények állapota','p95 (ms)')
z=a.bar(labels,q.p95,width=.5,color=cols,label='Helyi mérés');a.bar_label(z,fmt='%.1f',padding=4);a.set_ylim(0,170)
fig.text(.032,.772,'Hosztolt minta nincs. A két környezet teljesítménye nem hasonlítható össze.',fontsize=9.6)
write(fig,'13_kornyezet')
g=load('foglalas')
fig,a=axnew('50 fizetésindítás · kapcsolati időtúllépések','darab')
for i,batch in enumerate(['race','race_after']):
 y=g[g.batch==batch].groupby('pool').timeouts.median()
 pos=np.arange(3)+(.16 if i else -.16)
 z=a.bar(pos,y,.30,color=cols[1+i],label=['Javítás előtt','Javítás után'][i]);a.bar_label(z,padding=3)
a.set_xticks(range(3),['6 kapcsolat','10 kapcsolat','16 kapcsolat']);a.set_ylim(0,52);legend(a);write(fig,'14_foglalas')
g=allr[allr.run.str.startswith('tune')].copy()
g['size']=g.run.str.extract(r'p(\d+)A')[0].astype(int)
fig,a=axnew('Kapcsolati készlet · 50 kliens, közvetlen olvasás','kérés/s')
for i,size in enumerate([6,10,16]):
 y=g[g['size']==size].rps
 a.scatter([i-.10,i,i+.10],y,color=cols[i],s=42)
 a.hlines(y.median(),i-.28,i+.28,color=cols[i],lw=2)
 a.text(i,y.max()+3,f'{y.median():.1f}'.replace('.',','),ha='center')
a.set_xticks(range(3),['6 kapcsolat','10 kapcsolat','16 kapcsolat']);a.set_ylim(0,150)
fig.text(.032,.784,'A három pont a három futás, a vízszintes vonal a medián.',fontsize=9.6)
write(fig,'15_keszlet')
g=load('bongeszo').groupby('test').median(numeric_only=True).loc[['50','200','500','1000','png']]
fig,a=axnew('Builder · a három ciklus mediánja','ms')
for i,y in enumerate(['load','save']):
 z=a.bar(np.arange(5)+(.16 if i else -.16),g[y],.30,color=cols[i*2],label=['Betöltés','Mentés'][i]);a.bar_label(z,fmt='%.0f',padding=3)
a.set_xticks(range(5),['50','200','500','1000','50 + PNG']);a.set_xlabel('Blokkok száma');a.set_ylim(0,1450);legend(a);write(fig,'16_builder')
