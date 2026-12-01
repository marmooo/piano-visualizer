import{calcKeyLayout,extractNotesFromMidy,hitTestKey,}from"./piano-visualizer.js";export{calcKeyLayout,extractNotesFromMidy,hitTestKey};const MODULE_URL=import.meta.url;export const BOOTSTRAP_CLASSES=["align-items-center","d-block","d-flex","d-inline-block","flex-column","flex-wrap","form-check","form-check-inline","form-check-input","form-control","form-control-color","form-control-sm","form-range","form-select","form-select-sm","gap-1","gap-2","p-0","pb-1","pb-3","pt-1","small","w-auto"];const STYLE=`
.visualizerCanvas { position:absolute; width:100%; height:100%; pointer-events:none; }
.backgroundLayer {
  position:absolute; top:0; left:0; width:100%; height:100%;
  object-fit:cover; object-position:center; pointer-events:none;
}
/* touch-action: a finger drag on the panel must not scroll / zoom the page */
#controls { width:220px; touch-action:none; }
#controls > details > summary { cursor:grab; font-weight:600; user-select:none; -webkit-user-select:none; }
/* closed: shrink to just the title */
#controls:has(> details:not([open])) { width:auto; padding:.5rem .75rem !important; }
`,SETTINGS_HTML=`<details>
  <summary>Global</summary>
  <label class="d-block">Speed:
    <input class="form-range" type="range" id="speedFactor" min="0.1" max="3" step="0.05" value="1">
  </label>
  <label class="d-block">Scroll Distance Factor:
    <input class="form-range" type="range" id="scrollDistanceFactor" min="0.1" max="3" step="0.05" value="1">
  </label>
  <label class="d-block">Start Delay:
    <input class="form-range" type="range" id="startDelay" min="0.1" max="3" step="0.1" value="2">
  </label>

  <div class="pb-3">
    <select class="form-select form-select-sm d-inline-block" id="backgroundPreset">
      <option value="">Background: None</option>
      <option value="data/nasa-blue-marble.webp">Image 1: NASA Blue Marble</option>
      <option value="data/nasa-galaxy.webp">Image 2: NASA Galaxy</option>
      <option value="data/nasa-drift-ice.webp">Image 3: NASA Drift Ice</option>
      <option value="data/japan-river.webp">Image 4: Japan River</option>
      <option value="data/japan-lake.webp">Image 5: Japan Lake</option>
      <option value="data/japan-sky.webp">Image 6: Japan Sky</option>
      <option value="data/japan-mountain.webp">Image 7: Japan Mountain</option>
      <option value="data/japan-pagoda.webp">Image 8: Japan Pagoda</option>
      <option value="data/japan-cave.webp">Image 9: Japan Cave</option>
      <option value="data/japan-shrine.webp">Image 10: Japan Shrine</option>
      <option value="data/fantasy-forest.webp">Image 11: Fantasy Forest</option>
      <option value="data/fantasy-lake.webp">Image 12: Fantasy Lake</option>
      <option value="data/fantasy-sea.webp">Image 13: Fantasy Sea</option>
      <option value="data/fantasy-flare.webp">Image 14: Fantasy Flare</option>
      <option value="data/cyber-space.webp">Image 15: Cyber Space</option>
      <option value="data/cyber-network.webp">Image 16: Cyber Network</option>
      <option value="data/cyber-magic.webp">Image 17: Cyber Magic</option>
      <option value="data/movie-earth.webm">Move 1: Earth</option>
      <option value="data/movie-matrix-code.webm">Movie 2: Matrix Code</option>
      <option value="data/movie-number-stream.webm">Movie 3: Number Stream</option>
      <option value="data/movie-water.webm">Movie 4: Water</option>
      <option value="custom">Custom file...</option>
    </select>
    <input class="form-control form-control-sm d-inline-block" type="file" id="backgroundFile" accept="image/*,video/*">
  </div>
</details>
<details>
  <summary>Layout</summary>
  <label class="d-block">
    <select class="form-select form-select-sm d-inline-block w-auto" id="noteDirection">
      <option value="down">⬇</option>
      <option value="up">⬆</option>
      <option value="left">⬅</option>
      <option value="right">➡</option>
    </select>
    Note Direction
  </label>
  <label class="d-block">
    <select class="form-select form-select-sm d-inline-block w-auto" id="showPiano">
      <option value="piano">Piano</option>
      <option value="line">Line</option>
      <option value="none">None</option>
    </select>
    Piano / Line
  </label>
  <label class="d-block">Piano / Line Position:
    <input class="form-range" type="range" id="effects.pianoPosition" min="0" max="1" step="0.05" value="0">
  </label>
</details>
<details>
  <summary>Colors</summary>
  <div id="channelColorPickers" class="d-flex flex-wrap gap-2 pt-1 pb-3"></div>
</details>
<details>
  <summary>Piano</summary>
  <label class="d-block">Opacity:
    <input class="form-range" type="range" id="keyboardOptions.opacity" min="0" max="1" step="0.05" value="1">
  </label>
  <label class="form-check form-check-inline"><input class="form-check-input" type="checkbox" id="keyboardOptions.gradientEffect">Gradient</label>
  <label class="form-check form-check-inline"><input class="form-check-input" type="checkbox" id="keyboardOptions.pressEffect" checked>Press</label>
  <label class="d-block">Key Aspect Ratio (H / W):
    <input class="form-range" type="range" id="keyboardOptions.keyAspectRatio" min="1" max="8" step="0.1" value="4">
  </label>
  <label class="d-block">
    <select class="form-select form-select-sm d-inline-block w-auto" id="keyboardOptions.labels">
      <option value="none">Off</option>
      <option value="c" selected>C4, C5 …</option>
      <option value="do">ド4, ド5 …</option>
    </select>
    Note names
  </label>
</details>
<details>
  <summary>Line</summary>
  <label class="d-block">Opacity:
    <input class="form-range" type="range" id="lineOptions.opacity" min="0" max="1" step="0.05" value="1">
  </label>
  <label class="d-block">Color:
    <input type="color" id="lineOptions.color" value="#888888" class="form-control form-control-color d-inline-block">
  </label>
</details>
<details>
  <summary>Note</summary>
  <label class="d-block">Thickness:
    <input class="form-range" type="range" id="noteOptions.thickness" min="0.1" max="2" step="0.05" value="0.7">
  </label>
  <label class="d-block">Opacity:
    <input class="form-range" type="range" id="noteOpacity" min="0" max="1" step="0.05" value="1">
  </label>
  <label class="d-block">
    <select class="form-select form-select-sm d-inline-block w-auto" id="noteOptions.drawMethod">
      <option value="roundRect">Round</option>
      <option value="fillRect">Square</option>
    </select>
    Corner
  </label>
  <label class="form-check d-block">
    <input class="form-check-input" type="checkbox" id="noteOptions.strokeOnly">
    Stroke Only
  </label>
  <label class="d-block">
    <select class="form-select form-select-sm d-inline-block w-auto" id="noteOptions.strokeDash">
      <option value="none">None</option>
      <option value="dotted">Dotted</option>
      <option value="dashed">Dashed</option>
    </select>
    Stroke Dash
  </label>
  <label class="d-block">Stroke Width:
    <input class="form-range" type="range" id="noteOptions.strokeWidth" min="1" max="10" step="0.5" value="2">
  </label>
</details>
<details>
  <summary>Fog</summary>
  <div class="d-flex flex-wrap gap-1 pb-1">
    <label class="form-check form-check-inline"><input class="form-check-input" type="checkbox" id="fog.top">Top</label>
    <label class="form-check form-check-inline"><input class="form-check-input" type="checkbox" id="fog.bottom">Bottom</label>
    <label class="form-check form-check-inline"><input class="form-check-input" type="checkbox" id="fog.left">Left</label>
    <label class="form-check form-check-inline"><input class="form-check-input" type="checkbox" id="fog.right">Right</label>
    <label class="form-check form-check-inline"><input class="form-check-input" type="checkbox" id="fog.pianoNear">Piano Near</label>
    <label class="form-check form-check-inline"><input class="form-check-input" type="checkbox" id="fog.pianoFar">Piano Far</label>
  </div>
  <label class="d-block">Color:
    <input type="color" id="fogOptions.color" value="#000000" class="form-control form-control-color d-inline-block">
  </label>
  <label class="d-block">Opacity:
    <input class="form-range" type="range" id="fogOptions.opacity" min="0" max="1" step="0.05" value="0.85">
  </label>
  <label class="d-block">Size:
    <input class="form-range" type="range" id="fogOptions.size" min="0.05" max="0.6" step="0.01" value="0.25">
  </label>
</details>
<details>
  <summary>Effects</summary>
  <label class="form-check form-check-inline"><input class="form-check-input" type="checkbox" id="effects.glow">Glow (cost++)</label>
  <label class="d-block">
    <select class="form-select form-select-sm d-inline-block w-auto" id="particleOptions.type">
      <option value="none">None</option>
      <option value="burst" selected>Burst</option>
      <option value="spark">Spark</option>
      <option value="steam">Steam</option>
      <option value="electric">Electric</option>
      <option value="fire">Fire</option>
      <option value="star">Star</option>
      <option value="bubble">Bubble</option>
      <option value="confetti">Confetti</option>
    </select>
    Particle
  </label>
  <hr>
  <label class="form-check form-check-inline"><input class="form-check-input" type="checkbox" id="noteOptions.fadeEffect">Fade</label>
  <label class="form-check form-check-inline"><input class="form-check-input" type="checkbox" id="effects.bounce">Bounce</label>
  <label class="form-check form-check-inline"><input class="form-check-input" type="checkbox" id="effects.ignite">Ignite</label>
</details>
`;export class Draggable{static defaultOptions={offset:10,touchOffset:16,dragThreshold:4};static draggableElements=new Set;static highestZIndex=1;element;options={};isDragging=!1;pointerId=null;moved=!1;suppressClick=!1;startX;startY;initialLeft;initialTop;constructor(e,t={}){this.element=e,this.options={...Draggable.defaultOptions,...t},Draggable.draggableElements.add(this.element),this.init()}init(){this.element.style.position="absolute",this.element.style.cursor="grab",this.element.addEventListener("pointerdown",this.onPointerDown),this.element.addEventListener("pointermove",this.onPointerMove),this.element.addEventListener("pointerup",this.onPointerUp),this.element.addEventListener("pointercancel",this.onPointerUp),this.element.addEventListener("lostpointercapture",this.onPointerUp),this.element.addEventListener("click",this.onClick,!0),this.element.style.zIndex||(Draggable.highestZIndex+=1,this.element.style.zIndex=Draggable.highestZIndex)}isInBorder(e){const{offset:a,touchOffset:r,handle:s}=this.options;if(s&&s.contains(e.target))return!0;const t=e.pointerType==="mouse"?a:r,n=this.element.getBoundingClientRect(),o=e.clientX-n.left,i=e.clientY-n.top;return o<=t||i<=t||n.width-o<=t||n.height-i<=t}clamp(e,t,n){const s=n-t;return Math.min(Math.max(e,Math.min(0,s)),Math.max(0,s))}onPointerDown=e=>{if(this.isDragging)return;if(e.pointerType==="mouse"&&e.button!==0)return;if(!this.isInBorder(e))return;e.preventDefault(),this.isDragging=!0,this.moved=!1,this.pointerId=e.pointerId,this.startX=e.clientX,this.startY=e.clientY,this.initialLeft=this.element.offsetLeft,this.initialTop=this.element.offsetTop,Draggable.highestZIndex+=1,this.element.style.zIndex=Draggable.highestZIndex};onPointerMove=e=>{if(!this.isDragging||e.pointerId!==this.pointerId)return;const o=e.clientX-this.startX,i=e.clientY-this.startY;if(!this.moved){if(Math.hypot(o,i)<this.options.dragThreshold)return;this.moved=!0,this.element.setPointerCapture(e.pointerId),this.element.style.cursor="grabbing"}let t=this.initialLeft+o,n=this.initialTop+i;const s=this.element.offsetParent;s&&(t=this.clamp(t,this.element.offsetWidth,s.clientWidth),n=this.clamp(n,this.element.offsetHeight,s.clientHeight)),this.element.style.left=t+"px",this.element.style.top=n+"px"};onPointerUp=e=>{if(!this.isDragging||e.pointerId!==this.pointerId)return;this.isDragging=!1,this.pointerId=null,this.element.hasPointerCapture(e.pointerId)&&this.element.releasePointerCapture(e.pointerId),this.element.style.cursor="grab",this.moved&&(this.suppressClick=!0,setTimeout(()=>{this.suppressClick=!1},0))};onClick=e=>{if(!this.suppressClick)return;this.suppressClick=!1,e.preventDefault(),e.stopPropagation()};destroy(){this.element.removeEventListener("pointerdown",this.onPointerDown),this.element.removeEventListener("pointermove",this.onPointerMove),this.element.removeEventListener("pointerup",this.onPointerUp),this.element.removeEventListener("pointercancel",this.onPointerUp),this.element.removeEventListener("lostpointercapture",this.onPointerUp),this.element.removeEventListener("click",this.onClick,!0),Draggable.draggableElements.delete(this.element),this.element.style=""}}function createWorker(){const e=new URL("./visualizer-worker.js",MODULE_URL);if(e.origin===location.origin)return new Worker(e,{type:"module"});const t=`import "${e.href}";`,n=new Blob([t],{type:"text/javascript"});return new Worker(URL.createObjectURL(n),{type:"module"})}function createElement(e,t){const n=document.createElement(e);for(const[e,s]of Object.entries(t))e==="hidden"?n.hidden=s:n.setAttribute(e,s);return n}export function mountVisualizer({container:e,settings:t,isRunning:n,getCurrentTime:s,onEnded:o}){if(!document.getElementById("visualizerUiStyle")){const e=document.createElement("style");e.id="visualizerUiStyle",e.textContent=STYLE,document.head.appendChild(e)}const c=createElement("img",{id:"backgroundImage",class:"backgroundLayer",hidden:!0}),r=createElement("video",{id:"backgroundVideo",class:"backgroundLayer",hidden:!0,loop:"",muted:"",autoplay:"",playsinline:""});r.muted=!0;const l=createElement("canvas",{id:"mainCanvas",class:"visualizerCanvas"}),m=createElement("canvas",{id:"particleCanvas",class:"visualizerCanvas"}),d=createElement("canvas",{id:"keyboardCanvas",class:"visualizerCanvas"}),f=createElement("canvas",{id:"lineCanvas",class:"visualizerCanvas"});e.prepend(c,r,l,m,d,f),t.innerHTML=SETTINGS_HTML;const h=globalThis.devicePixelRatio||1,g=l.transferControlToOffscreen(),b=d.transferControlToOffscreen(),v=m.transferControlToOffscreen(),w=f.transferControlToOffscreen(),i=createWorker();i.postMessage({type:"init",mainCanvas:g,keyboardCanvas:b,particleCanvas:v,lineCanvas:w},[g,b,v,w]),i.addEventListener("message",e=>{e.data.type==="ended"&&o&&o()});function u(){const e=l.clientWidth*h,t=l.clientHeight*h;i.postMessage({type:"call",method:"resize",args:[e,t]})}u(),globalThis.addEventListener("resize",u);function a(){n()||i.postMessage({type:"tick",currentTime:s()??0})}function M(){return{noteDirection:document.getElementById("noteDirection").value,showPiano:document.getElementById("showPiano").value,keyboardOptions:{keyAspectRatio:document.getElementById("keyboardOptions.keyAspectRatio").value},effects:{pianoPosition:document.getElementById("effects.pianoPosition").value}}}globalThis.backgroundImageEl=c,globalThis.backgroundVideoEl=r;const S=new Set(["mp4","webm","ogv","ogg","mov"]);function A(e){const t=e.split(".").pop().toLowerCase();return S.has(t)}function x(){c.hidden=!0,r.hidden=!0,r.pause(),r.removeAttribute("src"),c.removeAttribute("src")}function O(e){r.hidden=!0,r.pause(),r.removeAttribute("src"),c.src=e,c.hidden=!1}function p(e){c.hidden=!0,c.removeAttribute("src"),r.src=e,r.hidden=!1,r.play().catch(()=>{})}function C(e){A(e)?p(e):O(e)}function E(e){if(!e)return;const t=URL.createObjectURL(e);e.type.startsWith("video/")?p(t):e.type.startsWith("image/")&&O(t)}document.getElementById("backgroundPreset").addEventListener("change",e=>{const t=e.currentTarget.value,n=document.getElementById("backgroundFile");t==="custom"?n.click():t?C(new URL(t,MODULE_URL).href):x()}),document.getElementById("backgroundFile").addEventListener("change",e=>{E(e.target.files[0])}),document.getElementById("showPiano").addEventListener("change",e=>{const t=e.currentTarget.value;d.style.display=t==="none"?"none":"block",i.postMessage({type:"call",method:"updateOption",args:["showPiano",t]}),a()});for(const e of["noteDirection","speedFactor","scrollDistanceFactor","noteOptions.thickness","keyboardOptions.keyAspectRatio","keyboardOptions.labels","effects.pianoPosition"])document.getElementById(e).addEventListener("change",t=>{i.postMessage({type:"call",method:"updateOption",args:[e,t.currentTarget.value]}),a()});for(const e of["effects.glow","effects.bounce","effects.ignite","noteOptions.fadeEffect","keyboardOptions.gradientEffect","keyboardOptions.pressEffect"])document.getElementById("particleOptions.type").addEventListener("change",e=>{i.postMessage({type:"call",method:"updateOption",args:["particleOptions.type",e.currentTarget.value]}),a()}),document.getElementById(e).addEventListener("change",t=>{i.postMessage({type:"call",method:"updateOption",args:[e,t.currentTarget.checked]}),a()});i.postMessage({type:"call",method:"updateOption",args:["keyboardOptions.labels",document.getElementById("keyboardOptions.labels").value]});function k(){const e=["top","bottom","left","right","pianoNear","pianoFar"].filter(e=>document.getElementById(`fog.${e}`).checked);i.postMessage({type:"call",method:"updateOption",args:["fogOptions.targets",e]}),a()}for(const e of["top","bottom","left","right","pianoNear","pianoFar"])document.getElementById(`fog.${e}`).addEventListener("change",k);function _(){const e=document.getElementById("fogOptions.color").value,t=parseFloat(document.getElementById("fogOptions.opacity").value),n=parseInt(e.slice(1,3),16),s=parseInt(e.slice(3,5),16),o=parseInt(e.slice(5,7),16);i.postMessage({type:"call",method:"updateOption",args:["fogOptions.color",`rgba(${n},${s},${o},${t})`]}),a()}document.getElementById("fogOptions.color").addEventListener("input",_),document.getElementById("fogOptions.opacity").addEventListener("input",_),document.getElementById("fogOptions.size").addEventListener("input",e=>{i.postMessage({type:"call",method:"updateOption",args:["fogOptions.size",parseFloat(e.currentTarget.value)]}),a()});const y=["#ff6666","#ff9966","#ffcc66","#ccff66","#66ff66","#66ffcc","#66ccff","#6699ff","#9966ff","#cc66ff","#ff66cc","#ff6699","#999999","#99cc66","#66ffff","#ff99cc"],j=[...y];return function(){const t=document.getElementById("channelColorPickers");t.style.display="grid",t.style.gridTemplateColumns="repeat(4, 1fr)",t.style.gap="4px";for(let n=0;n<16;n++){const s=document.createElement("label");s.className="d-flex flex-column align-items-center small";const e=document.createElement("input");e.type="color",e.id=`channelColor.${n}`,e.value=y[n],e.className="form-control form-control-color p-0",e.style.width="32px",e.style.height="32px",e.addEventListener("input",e=>{j[n]=e.currentTarget.value,i.postMessage({type:"call",method:"updateOption",args:["channelColors",[...j]]}),a()}),s.appendChild(e),s.appendChild(document.createTextNode(`ch${n+1}`)),t.appendChild(s)}}(),document.getElementById("noteOpacity").addEventListener("input",e=>{i.postMessage({type:"call",method:"updateOption",args:["noteOpacity",parseFloat(e.currentTarget.value)]}),a()}),document.getElementById("keyboardOptions.opacity").addEventListener("input",e=>{i.postMessage({type:"call",method:"updateOption",args:["keyboardOptions.opacity",parseFloat(e.currentTarget.value)]}),a()}),document.getElementById("lineOptions.color").addEventListener("input",e=>{i.postMessage({type:"call",method:"updateOption",args:["lineOptions.color",e.currentTarget.value]}),a()}),document.getElementById("lineOptions.opacity").addEventListener("input",e=>{i.postMessage({type:"call",method:"updateOption",args:["lineOptions.opacity",parseFloat(e.currentTarget.value)]}),a()}),document.getElementById("noteOptions.drawMethod").addEventListener("change",e=>{i.postMessage({type:"call",method:"updateOption",args:["noteOptions.drawMethod",e.currentTarget.value]}),a()}),document.getElementById("noteOptions.strokeOnly").addEventListener("change",e=>{i.postMessage({type:"call",method:"updateOption",args:["noteOptions.strokeOnly",e.currentTarget.checked]}),a()}),document.getElementById("noteOptions.strokeDash").addEventListener("change",e=>{i.postMessage({type:"call",method:"updateOption",args:["noteOptions.strokeDash",e.currentTarget.value]}),a()}),document.getElementById("noteOptions.strokeWidth").addEventListener("input",e=>{i.postMessage({type:"call",method:"updateOption",args:["noteOptions.strokeWidth",parseFloat(e.currentTarget.value)]}),a()}),{worker:i,dpr:h,mainCanvas:l,keyboardCanvas:d,particleCanvas:m,lineCanvas:f,backgroundImageEl:c,backgroundVideoEl:r,resize:u,nudge:a,getKeyboardView:M}}