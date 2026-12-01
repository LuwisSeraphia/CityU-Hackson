import { AgentChatPanel } from '../src/index.js';
import '../src/style.css';
import './style.css';
let panel;
const field=document.querySelector('#world');field.value=new URLSearchParams(location.search).get('world')||'planet-local';
function mount(){panel?.dispose();panel=new AgentChatPanel(document.querySelector('#chat'),{worldId:field.value.trim()||'planet-local'});}
document.querySelector('#world-form').onsubmit=event=>{event.preventDefault();mount();};mount();
window.addEventListener('pagehide',()=>panel.dispose(),{once:true});
