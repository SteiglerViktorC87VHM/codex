"""From Frontend/modular-ecommerce, generate a throwaway instrumented test on stdout."""
from pathlib import Path
src=Path('test/builder-performance.cjs').read_text()
def swap(old,new):
 global src
 assert src.count(old)==1,old
 src=src.replace(old,new)
swap('[50, 200, 500].includes(size)','[50, 200, 500, 1000].includes(size)')
swap('const page = await context.newPage();',"""await context.addInitScript(()=>{
  window.vitalData={long:[],lcp:null,cls:0};
  let first=-Infinity,last=-Infinity,sum=0;
  for(const name of ['longtask','layout-shift','largest-contentful-paint']){
    new PerformanceObserver(rows=>{for(const r of rows.getEntries()){
      if(name==='longtask') window.vitalData.long.push(r.duration);
      if(name==='largest-contentful-paint') window.vitalData.lcp=r.startTime;
      if(name==='layout-shift'&&!r.hadRecentInput){
        if(r.startTime-last>=1000||r.startTime-first>=5000){sum=0;first=r.startTime}
        last=r.startTime;sum+=r.value;
        window.vitalData.cls=Math.max(window.vitalData.cls,sum);
      }
    }}).observe({type:name,buffered:true})
  }
});
const vitals=async (target,session)=>{
  const raw=await session.send('Performance.getMetrics');
  const metrics=Object.fromEntries(raw.metrics.filter(m=>['ScriptDuration','LayoutDuration','RecalcStyleDuration','TaskDuration'].includes(m.name)).map(m=>[m.name,m.value]));
  return {...metrics,...await target.evaluate(()=>{
    const nav=performance.getEntriesByType('navigation')[0];
    const resources=performance.getEntriesByType('resource');
    return {...window.vitalData,ttfb:nav.responseStart-nav.startTime,
      transfer:nav.transferSize+resources.reduce((a,b)=>a+b.transferSize,0),resources:resources.length};
  })};
};
const page = await context.newPage();""")
swap("const beforeNavigation = navigationProbe", "const editing=await vitals(page,cdp);const beforeNavigation = navigationProbe")
swap('samples.push({','samples.push({ editing,shop:await vitals(storefront,storefrontCdp),undoMs,redoMs,')
swap("if (continuous) {\n          await page.getByRole('button', { name: 'Visszavonás'", "let undoMs,redoMs; if (continuous) {\n          const began=performance.now();await page.getByRole('button', { name: 'Visszavonás'")
swap("await page.getByRole('button', { name: 'Újraalkalmazás'", "const split=performance.now();undoMs=split-began;await page.getByRole('button', { name: 'Újraalkalmazás'")
swap('        }\n        const edited = performance.now();','          redoMs=performance.now()-split;\n        }\n        const edited = performance.now();')
swap('Buffer.concat([fixturePng,Buffer.alloc(24*1024, round)])',"""Buffer.from(await page.evaluate(seed=>{
 const cvs=document.createElement('canvas');cvs.width=1280;cvs.height=1024;
 const g=cvs.getContext('2d'),im=g.createImageData(1280,1024);
 let x=seed+1;
 for(let j=0;j<im.data.length;j++){x=(Math.imul(x,1664525)+1013904223)>>>0;im.data[j]=j%4===3?255:x>>>24}
 g.putImageData(im,0,0);return cvs.toDataURL('image/png').split(',')[1]
},round),'base64')""")
swap('element.naturalWidth)), 1);','element.naturalWidth)), 1280);')
swap("await cdp.send('Performance.enable');","await cdp.send('Performance.enable');if(continuous)await storefrontCdp.send('Performance.enable');")
print(src)
