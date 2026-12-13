"""
Mobile Performance + Loading System Patch v2
=============================================
Safe injection that preserves appjs integrity.

ROOT CAUSE of v1 bug: html.replace('</body>', ..., 1) replaced the FIRST
</body> which was INSIDE appjs (a JS string literal), not the real one.

Strategy:
  - CSS: injected into <head> (safe, no script interaction)
  - Loading JS: injected as new <script> after <body> tag (safe position)
  - Perf JS: injected before the LAST </body> (rfind, not find)
  - All Arabic/Farsi text uses Unicode escapes in JS strings
  - No regex on script content
  - No modification of any existing script element

Does NOT modify the SVG tree geometry or family data.
"""

LOADING_CSS = """
#ns-loader{position:fixed;left:0;top:0;right:0;bottom:0;z-index:75;display:flex;flex-direction:column;align-items:center;justify-content:center;pointer-events:none;font-family:Cairo,Tajawal,'Noto Naskh Arabic',system-ui,sans-serif;direction:rtl;opacity:1;transition:opacity .6s ease}
#ns-loader.done{opacity:0;pointer-events:none}
#ns-loader .ns-pct{font-size:clamp(28px,6vw,42px);font-weight:700;color:#E9D8A6;letter-spacing:2px;margin-bottom:8px;text-shadow:0 2px 12px rgba(0,0,0,.5)}
#ns-loader .ns-stage{font-size:clamp(13px,3vw,16px);font-weight:500;color:rgba(233,216,166,.7);margin-bottom:24px;text-shadow:0 1px 6px rgba(0,0,0,.4)}
#ns-loader .ns-bar-wrap{width:min(220px,60vw);height:3px;border-radius:2px;background:rgba(201,169,80,.12);overflow:hidden}
#ns-loader .ns-bar{height:100%;width:0%;border-radius:2px;background:linear-gradient(90deg,#C9A950,#E9D8A6);transition:width .3s ease}
.perf-interact #rxdeco{opacity:0.2!important;transition:none!important}
.perf-interact svg g.p .hl{display:none!important}
.perf-interact svg g.p .pt{fill-opacity:0.5!important;stroke:none!important}
.perf-interact .lm{stroke-width:0.4px!important;stroke-opacity:0.25!important}
.perf-interact .rxvig,.perf-interact .rxatm{display:none!important}
.perf-low .rxvig,.perf-low .rxatm{display:none!important}
.perf-low #rxdeco{opacity:0.4!important}
.perf-low svg g.p .hl{fill-opacity:0.06!important}
.perf-low svg g.p .pt{stroke:none!important}
.perf-low .lm{fill-opacity:0.35!important;stroke:none!important}
#rxdeco,svg g.p .hl,svg g.p .pt,.lm{transition:opacity .4s,fill-opacity .4s,stroke-opacity .4s}
.perf-interact #rxdeco,.perf-interact svg g.p .hl{transition:none!important}
"""

# All Arabic/Farsi strings use \\uXXXX escapes — no raw multibyte in JS source.
# ٠ = \\u0660, ٪ = \\u066a
# تهيئة المنصة = \\u062a\\u0647\\u064a\\u0626\\u0629 \\u0627\\u0644\\u0645\\u0646\\u0635\\u0629
# etc.
LOADING_JS = """(function(){
'use strict';
var el=document.createElement('div');
el.id='ns-loader';
el.innerHTML='<div class="ns-pct">\\u0660\\u066a<\\/div><div class="ns-stage">\\u062a\\u0647\\u064a\\u0626\\u0629 \\u0627\\u0644\\u0645\\u0646\\u0635\\u0629<\\/div><div class="ns-bar-wrap"><div class="ns-bar"><\\/div><\\/div>';
document.documentElement.appendChild(el);
var pctEl=el.querySelector('.ns-pct'),stageEl=el.querySelector('.ns-stage'),barEl=el.querySelector('.ns-bar');
var lang=(document.documentElement.getAttribute('lang')||(function(){try{return localStorage.getItem('nsr_lang')}catch(e){return null}})()||'ar').toLowerCase();
if(lang!=='en'&&lang!=='fa')lang='ar';
var stages={
ar:[[0,'\\u062a\\u0647\\u064a\\u0626\\u0629 \\u0627\\u0644\\u0645\\u0646\\u0635\\u0629'],[15,'\\u062a\\u062d\\u0645\\u064a\\u0644 \\u0628\\u064a\\u0627\\u0646\\u0627\\u062a \\u0627\\u0644\\u0639\\u0627\\u0626\\u0644\\u0629'],[35,'\\u062a\\u062c\\u0647\\u064a\\u0632 \\u0627\\u0644\\u0645\\u0634\\u062c\\u0631\\u0629'],[55,'\\u062a\\u0647\\u064a\\u0626\\u0629 \\u0627\\u0644\\u0645\\u062d\\u0631\\u0643 \\u0627\\u0644\\u062a\\u0641\\u0627\\u0639\\u0644\\u064a'],[75,'\\u0627\\u0633\\u062a\\u0639\\u0627\\u062f\\u0629 \\u0625\\u0639\\u062f\\u0627\\u062f\\u0627\\u062a \\u0627\\u0644\\u0645\\u0633\\u062a\\u062e\\u062f\\u0645'],[95,'\\u0627\\u0644\\u0645\\u0646\\u0635\\u0629 \\u062c\\u0627\\u0647\\u0632\\u0629']],
en:[[0,'Initializing platform'],[15,'Loading family data'],[35,'Preparing family tree'],[55,'Starting interactive engine'],[75,'Restoring user settings'],[95,'Platform ready']],
fa:[[0,'\\u0622\\u0645\\u0627\\u062f\\u0647\\u200c\\u0633\\u0627\\u0632\\u06cc \\u067e\\u0644\\u062a\\u0641\\u0631\\u0645'],[15,'\\u0628\\u0627\\u0631\\u06af\\u0630\\u0627\\u0631\\u06cc \\u062f\\u0627\\u062f\\u0647\\u200c\\u0647\\u0627\\u06cc \\u062e\\u0627\\u0646\\u0648\\u0627\\u062f\\u0647'],[35,'\\u0622\\u0645\\u0627\\u062f\\u0647\\u200c\\u0633\\u0627\\u0632\\u06cc \\u0634\\u062c\\u0631\\u0647\\u200c\\u0646\\u0627\\u0645\\u0647'],[55,'\\u0631\\u0627\\u0647\\u200c\\u0627\\u0646\\u062f\\u0627\\u0632\\u06cc \\u0645\\u0648\\u062a\\u0648\\u0631 \\u062a\\u0639\\u0627\\u0645\\u0644\\u06cc'],[75,'\\u0628\\u0627\\u0632\\u06cc\\u0627\\u0628\\u06cc \\u062a\\u0646\\u0638\\u06cc\\u0645\\u0627\\u062a \\u06a9\\u0627\\u0631\\u0628\\u0631'],[95,'\\u067e\\u0644\\u062a\\u0641\\u0631\\u0645 \\u0622\\u0645\\u0627\\u062f\\u0647 \\u0627\\u0633\\u062a']]
};
var stageList=stages[lang]||stages.ar;
stageEl.textContent=stageList[0][1];
el.style.direction=(lang==='en')?'ltr':'rtl';
var arabicNums=['\\u0660','\\u0661','\\u0662','\\u0663','\\u0664','\\u0665','\\u0666','\\u0667','\\u0668','\\u0669'];
var farsiNums=['\\u06f0','\\u06f1','\\u06f2','\\u06f3','\\u06f4','\\u06f5','\\u06f6','\\u06f7','\\u06f8','\\u06f9'];
function localNum(n){var s=String(n);if(lang==='ar')return s.replace(/[0-9]/g,function(d){return arabicNums[+d]});if(lang==='fa')return s.replace(/[0-9]/g,function(d){return farsiNums[+d]});return s}
var currentPct=0;
function setPct(pct){pct=Math.min(100,Math.max(0,Math.round(pct)));if(pct<=currentPct)return;currentPct=pct;pctEl.textContent=localNum(pct)+(lang==='en'?'%':'\\u066a');barEl.style.width=pct+'%';for(var i=stageList.length-1;i>=0;i--){if(pct>=stageList[i][0]){stageEl.textContent=stageList[i][1];break}}}
var totalSteps=6,doneSteps=0;
function step(){doneSteps++;setPct(Math.round((doneSteps/totalSteps)*100))}
if(document.readyState==='loading'){document.addEventListener('DOMContentLoaded',function(){step()})}else{step()}
var dismissed=false;
function dismiss(){if(dismissed)return;dismissed=true;setPct(100);setTimeout(function(){el.classList.add('done');setTimeout(function(){if(el.parentNode)el.parentNode.removeChild(el)},800)},300);clearInterval(checkTimer);clearInterval(minTimer)}
var checkTimer=setInterval(function(){
var tree=document.getElementById('tree'),stage=document.getElementById('stage'),whS=document.getElementById('whS');
if(tree&&doneSteps<2)step();
if(stage&&doneSteps<3)step();
if(whS&&doneSteps<4)step();
if(whS&&whS.classList.contains('on')&&doneSteps<5)step();
var chooser=document.getElementById('chooser');
var chooserVis=chooser&&chooser.classList.contains('on');
var appReady=whS&&whS.classList.contains('on');
if(chooserVis||appReady){if(doneSteps<6)step();dismiss()}
if(performance.now()>15000&&doneSteps>=1){dismiss()}
},200);
var minTimer=setInterval(function(){if(currentPct<90&&currentPct>0){setPct(currentPct+1)}else if(currentPct>=90){clearInterval(minTimer)}},300);
window.__nsLoader={setPct:setPct,step:step};
})();"""

PERF_JS = """(function(){
'use strict';
var isMobile=/Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);
var cores=navigator.hardwareConcurrency||2;
var memGB=navigator.deviceMemory||2;
var isWeak=isMobile&&(cores<=4||memGB<=3);
var app=document.getElementById('app')||document.documentElement;
if(isWeak)app.classList.add('perf-low');
var iTimer=null;
function startI(){app.classList.add('perf-interact');clearTimeout(iTimer)}
function endI(){clearTimeout(iTimer);iTimer=setTimeout(function(){app.classList.remove('perf-interact')},250)}
document.addEventListener('touchstart',startI,{passive:true});
document.addEventListener('touchmove',startI,{passive:true});
document.addEventListener('touchend',endI,{passive:true});
document.addEventListener('touchcancel',endI,{passive:true});
document.addEventListener('wheel',function(){startI();endI()},{passive:true});
var tracked=[];
var _si=window.setInterval;
window.setInterval=function(fn,ms){var id=_si.call(window,fn,ms);if(ms<5000)tracked.push(id);return id};
document.addEventListener('visibilitychange',function(){if(document.hidden)tracked.forEach(function(id){clearInterval(id)})});
if(isMobile){var slow=0,fc=0,lt=performance.now();function chk(){var n=performance.now(),d=n-lt;lt=n;fc++;if(d>50)slow++;if(fc%60===0){if(slow/60>0.3&&!app.classList.contains('perf-low'))app.classList.add('perf-low');slow=0}requestAnimationFrame(chk)}requestAnimationFrame(chk)}
})();"""


def patch(html):
    """Inject loading system + performance optimizations.

    SAFE injection strategy:
    1. CSS goes into <head> — no interaction with scripts.
    2. Loading JS goes as a NEW <script> right after <body> tag —
       this is BEFORE any existing scripts so it runs first.
    3. Perf JS goes before the LAST </body> (using rfind, not find/replace)
       to avoid hitting </body> strings inside appjs.

    No existing script elements are modified.
    No regex is used on script content.
    """

    # ── Validate: appjs must survive intact ──
    appjs_tag = '<script id="appjs" type="text/plain">'
    appjs_pos = html.find(appjs_tag)
    if appjs_pos >= 0:
        appjs_content_start = appjs_pos + len(appjs_tag)
        appjs_close = html.find('</script>', appjs_content_start)
        appjs_len_before = appjs_close - appjs_content_start

    # ── 1. Inject CSS into <head> ──
    head_end = html.find('</head>')
    if head_end < 0:
        raise ValueError("No </head> found in HTML")
    css_block = '<style id="ns-load-css">' + LOADING_CSS + '</style>\n'
    html = html[:head_end] + css_block + html[head_end:]

    # ── 2. Inject loading JS after <body> tag ──
    body_start = html.find('<body')
    if body_start < 0:
        raise ValueError("No <body> found in HTML")
    body_tag_end = html.find('>', body_start) + 1
    # Use <\/div> in innerHTML to avoid any HTML parser issues
    loader_block = '<script id="ns-loader-js">' + LOADING_JS + '</scr' + 'ipt>\n'
    html = html[:body_tag_end] + loader_block + html[body_tag_end:]

    # ── 3. Inject perf JS before the LAST </body> ──
    # CRITICAL: use rfind (reverse find) to get the REAL </body>,
    # not one that may appear inside a string in appjs
    last_body_end = html.rfind('</body>')
    if last_body_end < 0:
        raise ValueError("No </body> found in HTML")
    perf_block = '<script id="ns-perf-js">' + PERF_JS + '</scr' + 'ipt>\n'
    html = html[:last_body_end] + perf_block + html[last_body_end:]

    # ── Validate: appjs must still be intact ──
    if appjs_pos >= 0:
        new_appjs_pos = html.find(appjs_tag)
        new_content_start = new_appjs_pos + len(appjs_tag)
        new_close = html.find('</script>', new_content_start)
        appjs_len_after = new_close - new_content_start
        if appjs_len_after != appjs_len_before:
            raise RuntimeError(
                f"APPJS CORRUPTED! Before: {appjs_len_before}, After: {appjs_len_after}. "
                f"Aborting patch."
            )

    return html


if __name__ == '__main__':
    import sys
    if len(sys.argv) > 1:
        infile = sys.argv[1]
        outfile = sys.argv[2] if len(sys.argv) > 2 else infile.replace('.html', '_perf.html')
        with open(infile, 'r', encoding='utf-8') as f:
            html = f.read()
        result = patch(html)
        with open(outfile, 'w', encoding='utf-8') as f:
            f.write(result)
        print(f'Patched: {infile} -> {outfile} ({len(result):,} bytes)')
    else:
        print('Performance + Loading patch v2 ready')
        print('Usage: python perf_patch2.py input.html [output.html]')
