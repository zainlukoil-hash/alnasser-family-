"""
TTS (Text-to-Speech) Fix for Biography Narration
=================================================
Fixes the voiceschanged timing issue on mobile browsers.
Injected as a script AFTER appjs executes, overriding the
voice-selection functions with robust versions.

Does NOT modify appjs content (preserves sig integrity).
"""

# This script overrides nfFVoice, nfFCan, nfFSay, and pickVoice
# AFTER appjs has defined them. The overrides:
# 1. Cache voices after voiceschanged fires
# 2. Retry voice loading with a warm-up on first user gesture
# 3. Handle iOS audio unlock requirement
# 4. Show clear feedback when no voice is available
# 5. Prefer local voices (no network transmission)
# 6. Handle long text with sentence chunking (already in spkChunks)

TTS_FIX_JS = r"""(function(){
'use strict';
if(!window.speechSynthesis)return;
var SS=window.speechSynthesis;
var _vc=[];var _vReady=false;

function loadV(){
  try{var v=SS.getVoices()||[];if(v.length>0){_vc=v;_vReady=true}}catch(e){}
}
loadV();
try{SS.onvoiceschanged=function(){
  loadV();
  if(typeof snd==='function')try{snd()}catch(e){}
}}catch(e){}
/* poll for voices on mobile (some browsers never fire voiceschanged) */
if(!_vReady){var vp=setInterval(function(){loadV();if(_vReady)clearInterval(vp)},250);setTimeout(function(){clearInterval(vp)},8000)}

function findVoice(langPre){
  if(!_vc.length)loadV();
  var best=null;
  _vc.forEach(function(v){
    var l=String(v.lang||'').toLowerCase().replace('_','-');
    if(l.indexOf(langPre)!==0)return;
    if(!best)best=v;
    else if(v.localService&&!best.localService)best=v;
    else if(langPre==='ar'&&/iq/.test(l)&&!/iq/.test(best.lang.toLowerCase()))best=v;
  });
  return best;
}

/* override nfFVoice — biography voice */
window.nfFVoice=function(){
  var p=typeof LANG!=='undefined'?(LANG==='en'?'en':LANG==='fa'?'fa':'ar'):'ar';
  return findVoice(p);
};

/* override nfFCan — can the biography speak? */
window.nfFCan=function(){return !!(SS&&window.SpeechSynthesisUtterance&&nfFVoice())};

/* override pickVoice — guide (AST) voice */
window.pickVoice=function(){
  if(!window.canSpeak||!canSpeak())return null;
  var p=typeof LANG!=='undefined'?(LANG==='en'?'en':LANG==='fa'?'fa':'ar'):'ar';
  return findVoice(p);
};

/* override nfFSay — the actual biography speak function */
var _origSpkChunks=window.spkChunks;
window.nfFSay=function(txt){
  try{
    if(!SS)return;
    if(SS.speaking||SS.pending)SS.cancel();
    if(!(typeof NFF!=='undefined'&&NFF.snd)||!txt)return;
    var v=nfFVoice();
    if(!v){
      /* voices not loaded yet — try one more time */
      loadV();v=nfFVoice();
      if(!v){
        if(typeof toast==='function'){
          var T2=typeof T==='function'?T:function(a){return a};
          toast(T2('لا يوجد صوت لهذه اللغة على جهازك','No voice available for this language on your device','برای این زبان صدایی روی دستگاه شما نیست'));
        }
        return;
      }
    }
    var chunks=typeof _origSpkChunks==='function'?_origSpkChunks(txt):[(txt||'').substring(0,200)];
    /* iOS audio unlock: a silent utterance on first gesture */
    if(!window._ttsUnlocked){
      window._ttsUnlocked=true;
      var su=new SpeechSynthesisUtterance('');
      su.volume=0;su.lang=v.lang;
      SS.speak(su);
    }
    chunks.forEach(function(c){
      var u=new SpeechSynthesisUtterance(c);
      u.voice=v;u.lang=v.lang;u.rate=.92;
      u.onstart=function(){if(typeof nfmDuck==='function')nfmDuck(true)};
      u.onend=u.onerror=function(){if(typeof nfmDuck==='function')nfmDuck(false)};
      /* Chrome bug: long utterances stop after ~15s. Keep-alive workaround: */
      var ka;
      u.onstart=function(){
        if(typeof nfmDuck==='function')nfmDuck(true);
        clearInterval(ka);
        ka=setInterval(function(){if(!SS.speaking){clearInterval(ka);return}SS.pause();SS.resume()},10000);
      };
      u.onend=u.onerror=function(){clearInterval(ka);if(typeof nfmDuck==='function')nfmDuck(false)};
      SS.speak(u);
    });
  }catch(e){}
};

/* override astSpeak — guide speak */
window.astSpeak=function(d){
  try{
    if(!canSpeak())return;
    SS.cancel();
    var v=pickVoice();
    var txt=typeof msgSpeech==='function'?msgSpeech(d):(d.textContent||'');
    var chunks=typeof spkChunks==='function'?spkChunks(txt):[(txt||'').substring(0,200)];
    chunks.forEach(function(c){
      var u=new SpeechSynthesisUtterance(c);
      if(v){u.voice=v;u.lang=v.lang}else{u.lang=typeof voiceTag==='function'?voiceTag():'ar-SA'}
      u.rate=.95;
      var ka;
      u.onstart=function(){clearInterval(ka);ka=setInterval(function(){if(!SS.speaking){clearInterval(ka);return}SS.pause();SS.resume()},10000)};
      u.onend=u.onerror=function(){clearInterval(ka)};
      SS.speak(u);
    });
  }catch(e){}
};
})();"""


def patch(html):
    """Inject TTS fix after the OTA/boot script (last executable script).

    The fix overrides speech functions AFTER appjs has been executed
    by the boot script. This preserves appjs content (sig integrity)
    while fixing the voice loading timing issue.
    """

    # Insert before </body> (the LAST one, using rfind)
    last_body = html.rfind('</body>')
    if last_body < 0:
        raise ValueError("No </body> found")

    tts_block = '<script id="ns-tts-fix">' + TTS_FIX_JS + '</scr' + 'ipt>\n'
    html = html[:last_body] + tts_block + html[last_body:]

    return html
