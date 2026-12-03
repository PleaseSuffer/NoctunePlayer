const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const events={},sent=[];let iframe,raf,themeView=false;
const manifest={id:'clock-test',palette:{background:'#000000'},capabilities:{motion:true,visualizer:'none',pointerDrag:true}};
const context={window:{addEventListener:(name,fn)=>events[name]=fn,requestEffectsFrame:fn=>raf=fn},
    document:{hidden:false,addEventListener(){},dispatchEvent(){},getElementById:()=>null,
        createElement:()=>iframe={style:{},setAttribute(){},remove(){},contentWindow:{postMessage:data=>sent.push(data)}},body:{prepend(){},classList:{add(){},remove(){},contains(){return themeView;}}}},
    matchMedia:()=>({matches:true}),appStorage:{getItem:()=>null,setItem(){}},
    noctune:{sceneThemes:{read:async()=>({apiVersion:2,manifest})}},
    innerWidth:1000,innerHeight:500,devicePixelRatio:1,crypto:require('node:crypto').webcrypto,
    TextEncoder,Uint8Array,Event,performance,setTimeout:()=>0,clearTimeout(){},
    btoa:value=>Buffer.from(value,'binary').toString('base64'),
    localAudioElement:null,radioAudioElement:null,isRadioMode:false};
vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../../src/renderer/effects/scene-host.js'),'utf8'),context);
(async()=>{
    const active=context.window.sceneThemes.activate({id:manifest.id});
    await new Promise(resolve=>setImmediate(resolve));
    const data=JSON.parse(Buffer.from(iframe.srcdoc.match(/type="application\/octet-stream">([^<]+)/)[1],'base64').toString());
    assert.deepEqual(data.initialFrame.playback,{position:null,duration:null,playing:false,live:false});
    const message=type=>events.message({source:iframe.contentWindow,data:{sceneChannel:data.channel,type}});
    message('ready');message('frame');await active;
    let now=100;
    const tick=()=>{raf(now+=100);if(sent.length)message('frame');return sent.at(-1)?.frame;};
    context.localAudioElement={currentTime:65.25,duration:240,paused:false,ended:false};
    assert.deepEqual(JSON.parse(JSON.stringify(tick().playback)),{position:65.25,duration:240,playing:true,live:false});
    const count=sent.length;tick();assert.equal(sent.length,count,'static scenes are not redrawn for an unchanged clock');
    assert.equal(tick().appearance.mode, 'light');
    let dark = false;
    context.document.body.getAttribute = () => dark ? 'dark' : null;
    const css = { '--bg-color': '#101b29', '--text-color': '#eff4ff', '--accent-color': '#aa88dd' };
    context.getComputedStyle = () => ({ getPropertyValue: key => css[key] });
    const createElement = context.document.createElement;
    context.document.createElement = tag => tag === 'canvas' ? { getContext: () => ({
        clearRect() {}, fillRect() {}, fillStyle: '#000000',
        getImageData() { return { data: [...[1, 3, 5].map(i => parseInt(this.fillStyle.slice(i, i + 2), 16)), 255] }; }
    }) } : createElement(tag);
    now += 250;
    const appearanceCount = sent.length;
    assert.deepEqual(JSON.parse(JSON.stringify(tick().appearance)), {
        mode: 'dark', baseMode: 'light', background: '#101b29', foreground: '#eff4ff', accent: '#aa88dd'
    }, 'custom palette takes precedence over the base mode');
    assert(sent.length > appearanceCount, 'static scene updates after UI palette change');
    const unchanged = sent.length; tick(); assert.equal(sent.length, unchanged);
    dark = true; css['--bg-color'] = '#ffffff'; now += 250;
    assert.equal(tick().appearance.mode, 'light');
    assert.equal(tick().appearance.baseMode, 'dark');
    css['--accent-color'] = '#55aa99'; now += 250;
    assert.equal(tick().appearance.accent, '#55aa99', 'accent-only changes also reach static scenes');
    events.pointerdown({pointerType:'mouse',pointerId:1,button:0,clientX:500,clientY:250,target:{closest:()=>null},preventDefault(){}});
    assert.equal(tick().pointer.drag.active,true,'a background drag wakes a static scene');
    events.pointermove({pointerType:'mouse',pointerId:1,buttons:1,clientX:700,clientY:300});
    assert.equal(tick().pointer.drag.x,200);
    events.pointerup({pointerId:1,button:0,clientX:750,clientY:350});
    const released=tick();assert.equal(released.pointer.drag.active,false);assert.equal(released.pointer.drag.x,250);assert.equal(released.motion,false,'manual input does not enable automatic animation');
    const afterDrag=sent.length;tick();assert.equal(sent.length,afterDrag,'static delivery settles after the final drag snapshot');
    context.localAudioElement.currentTime=66.1;assert.equal(tick().playback.position,66.1,'clock advances with all motion and FFT off');
    context.localAudioElement.paused=true;assert.equal(tick().playback.playing,false);
    context.localAudioElement.currentTime=17.8;assert.equal(tick().playback.position,17.8,'paused seek is delivered');
    context.localAudioElement={currentTime:0,duration:180,paused:true,ended:false};
    assert.equal(tick().playback.position,0,'track replacement resets the media position');
    context.localAudioElement.currentTime=360001;context.localAudioElement.duration=Infinity;
    assert.equal(tick().playback.position,360001);assert.equal(tick().playback.duration,null);
    context.isRadioMode=true;context.radioAudioElement={currentTime:999999,duration:Infinity,paused:false,ended:false};
    assert.deepEqual(JSON.parse(JSON.stringify(tick().playback)),{position:null,duration:null,playing:true,live:true});
    context.isRadioMode=false;context.localAudioElement=null;assert.equal(tick().playback.position,null);
    context.localAudioElement={currentTime:0,duration:240,paused:true,ended:false};
    context.trackTitle={textContent:'First track'};context.trackArtist={textContent:'Artist'};
    assert.equal(tick().playback.title,'First track');assert.equal(tick().playback.artist,'Artist');
    const beforeRename=sent.length;context.trackTitle.textContent='Next track';
    assert.equal(tick().playback.title,'Next track');assert(sent.length>beforeRename,'paused metadata changes redraw static themes');
    context.trackTitle.textContent='x'.repeat(600);assert.equal(tick().playback.title.length,512);
    context.localAudioElement=null;assert.equal(tick().playback.title,undefined,'empty playback has no stale title');
    context.document.getElementById=id=>id==='mini-player'?{getBoundingClientRect:()=>({x:0,y:400,width:1000,height:100})}:null;
    events['theme-view-changed']();assert.equal(tick().safeArea.height,100);
    themeView=true;events['theme-view-changed']();assert.equal(tick().safeArea,null,'hidden UI releases the safe area even for static themes');
    themeView=false;events['theme-view-changed']();assert.equal(tick().safeArea.height,100,'restoring UI restores its safe area');
    console.log('PASS: scene media clock, pause/seek/track replacement, long tracks, radio, effective UI palettes and static-frame delivery.');
})().catch(error=>{console.error(error);process.exitCode=1;});
