// Minimal storybook HUD rendered with DOM + CSS over the canvas.
// Deliberately not "web app" UI: no cards or buttons – ink, parchment tones, thin gold rules.
import type { Input, Action } from '../game/input';
import { Menu, MENU_CSS, MenuOpts } from './menu';
import { DIFFICULTIES } from '../content/growth';
import { FISH, ECHOES, fishSvg } from '../game/content';

const CSS = /* css */ `
#ui { position: fixed; inset: 0; pointer-events: none; user-select: none; -webkit-user-select: none; color: #f4ecd8;
  font-family: "Noto Serif SC", "Source Han Serif SC", "Songti SC", "STSong", "SimSun", "Hiragino Mincho ProN", Georgia, serif; overflow: hidden; }
#ui * { box-sizing: border-box; }
.hud { position: absolute; inset: 0; opacity: 0; transition: opacity 1.2s ease; }
.hud.on { opacity: 1; }
.hearts { position: absolute; left: max(22px, env(safe-area-inset-left)); top: 20px; display: flex; gap: 5px; filter: drop-shadow(0 2px 3px rgba(10,20,10,.55)); }
.leaf { width: 30px; height: 30px; transition: transform .25s cubic-bezier(.3,1.6,.5,1), opacity .3s; }
.leaf .fill { transition: opacity .35s, transform .35s; transform-origin: 50% 80%; }
.leaf.empty .fill { opacity: 0; transform: scale(.4); }
.leaf.pop { transform: scale(1.35) rotate(-8deg); }
.leaf.low { animation: lowpulse 1s ease-in-out infinite; }
@keyframes lowpulse { 50% { transform: scale(1.14); } }
.runes { position: absolute; right: max(22px, env(safe-area-inset-right)); top: 18px; display: flex; gap: 10px; align-items: center; filter: drop-shadow(0 2px 3px rgba(10,20,10,.55)); }
.rune { width: 34px; height: 34px; opacity: .32; transition: opacity .8s, filter .8s, transform .5s cubic-bezier(.3,1.6,.5,1); }
.rune.on { opacity: 1; filter: drop-shadow(0 0 7px rgba(140,255,220,.9)); transform: scale(1.08); }
.dew { font-size: 15px; letter-spacing: .08em; margin-left: 6px; display: flex; align-items: center; gap: 5px; text-shadow: 0 1px 3px rgba(0,0,0,.6); opacity: .92; }
.dew i { width: 11px; height: 14px; background: radial-gradient(circle at 40% 62%, #eaffff 0 18%, #8fe6e0 45%, #3fa7b5 100%); border-radius: 50% 50% 50% 50% / 62% 62% 40% 40%; display: inline-block; transform: rotate(0deg); box-shadow: 0 0 6px rgba(150,255,240,.5); }
.objective { position: absolute; left: max(24px, env(safe-area-inset-left)); top: 60px; font-size: 14px; letter-spacing: .12em; max-width: 46vw; text-shadow: 0 1px 4px rgba(0,0,0,.75), 0 0 12px rgba(0,0,0,.4); opacity: 0; transform: translateY(-4px); transition: opacity .8s, transform .8s; }
.objective.on { opacity: .88; transform: none; }
.objective::before { content: "◆"; font-size: 8px; margin-right: 8px; color: #e9c66b; vertical-align: 2px; }
.prompt { position: absolute; left: 50%; bottom: 17%; transform: translate(-50%, 8px); opacity: 0; transition: opacity .18s, transform .18s; display: flex; align-items: center; gap: 10px; font-size: 16px; letter-spacing: .14em; text-shadow: 0 1px 4px rgba(0,0,0,.8); white-space: nowrap; }
.prompt.on { opacity: 1; transform: translate(-50%, 0); }
.keycap { min-width: 26px; height: 26px; padding: 0 7px; border: 1.5px solid rgba(244,236,216,.9); border-radius: 7px; display: inline-flex; align-items: center; justify-content: center; font: 600 13px/1 Georgia, serif; letter-spacing: 0; background: rgba(20,26,20,.45); box-shadow: 0 2px 0 rgba(0,0,0,.35); }
.area { position: absolute; left: 50%; top: 13%; transform: translateX(-50%); text-align: center; opacity: 0; transition: opacity 1.4s ease; text-shadow: 0 2px 12px rgba(0,0,0,.6); padding: 22px 80px;
  background: radial-gradient(ellipse 50% 50% at 50% 50%, rgba(8,14,10,.4), rgba(8,14,10,0) 100%); white-space: nowrap; }
.area.on { opacity: 1; }
.area h2 { margin: 0; font-weight: 500; font-size: clamp(30px, 4.6vw, 54px); letter-spacing: .42em; padding-left: .42em; }
.area .rule { height: 1px; margin: 12px auto 9px; width: 0; background: linear-gradient(90deg, transparent, #e9c66b, transparent); transition: width 1.6s ease .2s; }
.area.on .rule { width: min(360px, 60vw); }
.area p { margin: 0; font: italic 15px/1 Georgia, serif; letter-spacing: .36em; opacity: .85; }
.dialog { position: absolute; left: 50%; bottom: max(26px, env(safe-area-inset-bottom)); width: min(760px, 92vw); transform: translate(-50%, 16px); opacity: 0; transition: opacity .25s, transform .25s; padding: 20px 30px 24px; pointer-events: auto;
  background: linear-gradient(180deg, rgba(24,30,24,.86), rgba(14,18,15,.92)); border-radius: 3px;
  box-shadow: 0 0 0 1px rgba(233,198,107,.55), 0 0 0 5px rgba(14,18,15,.5), 0 0 0 6px rgba(233,198,107,.22), 0 18px 50px rgba(0,0,0,.45); }
.dialog.on { opacity: 1; transform: translate(-50%, 0); }
.dialog .who { position: absolute; top: -15px; left: 26px; padding: 3px 16px 4px; font-size: 15px; letter-spacing: .28em; color: #1b2018; background: linear-gradient(180deg, #f0d68c, #d9b25a); border-radius: 2px; box-shadow: 0 2px 6px rgba(0,0,0,.4); }
.dialog .text { font-size: clamp(16px, 2vw, 20px); line-height: 1.85; letter-spacing: .08em; min-height: 3.7em; white-space: pre-wrap; }
.dialog .more { position: absolute; right: 22px; bottom: 10px; font-size: 12px; color: #e9c66b; opacity: 0; animation: bob 1s ease-in-out infinite; }
.dialog.wait .more { opacity: 1; }
@keyframes bob { 50% { transform: translateY(4px); } }
.item { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -30%); text-align: center; opacity: 0; transition: opacity .5s, transform .6s cubic-bezier(.2,1.2,.4,1); text-shadow: 0 2px 10px rgba(0,0,0,.7); width: 100vw; padding: 20px 0 22px;
  background: linear-gradient(90deg, rgba(8,14,10,0) 8%, rgba(8,14,10,.58) 30%, rgba(8,14,10,.58) 70%, rgba(8,14,10,0) 92%);
  border-image: linear-gradient(90deg, transparent 18%, rgba(233,198,107,.55) 40%, rgba(233,198,107,.55) 60%, transparent 82%) 1; border-width: 1px 0; border-style: solid; }
.item.on { opacity: 1; transform: translate(-50%, -8%); }
.item small { display: block; font-size: 13px; letter-spacing: .5em; color: #e9c66b; margin-bottom: 8px; }
.item b { display: block; font-weight: 500; font-size: clamp(26px, 3.6vw, 40px); letter-spacing: .3em; }
.item span { display: block; margin-top: 10px; font-size: 15px; letter-spacing: .12em; opacity: .9; }
.bars i { position: absolute; left: 0; right: 0; height: 0; background: #070907; transition: height .9s cubic-bezier(.6,0,.2,1); }
.bars i:first-child { top: 0; } .bars i:last-child { bottom: 0; }
.bars.on i { height: 9.5vh; }
.fade { position: absolute; inset: 0; background: #070a08; opacity: 1; transition: opacity 1s ease; }
.title { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; opacity: 0; transition: opacity 1.6s ease; pointer-events: none;
  background: linear-gradient(0deg, rgba(8,14,10,.62) 0%, rgba(8,14,10,0) 34%), radial-gradient(ellipse 62% 36% at 50% 43%, rgba(8,14,10,.42) 0%, rgba(8,14,10,0) 72%), radial-gradient(ellipse at 50% 42%, rgba(8,14,10,0) 0%, rgba(8,14,10,.12) 55%, rgba(8,14,10,.6) 100%); }
.title.on { opacity: 1; pointer-events: auto; }
.title h1 { margin: 0 0 0 .5em; font-weight: 500; font-size: clamp(54px, 10vw, 128px); letter-spacing: .5em; text-shadow: 0 4px 30px rgba(0,0,0,.55), 0 0 60px rgba(255,236,170,.25); transform: translateY(-6vh); }
.title .sub { transform: translateY(-6vh); font: italic clamp(13px, 1.5vw, 18px)/1 Georgia, serif; letter-spacing: .6em; margin-top: 6px; opacity: .9; text-shadow: 0 2px 8px rgba(0,0,0,.6); }
.title .rule { transform: translateY(-6vh); width: min(420px, 60vw); height: 1px; margin: 18px 0 14px; background: linear-gradient(90deg, transparent, #e9c66b, transparent); }
.title .start { position: absolute; bottom: 15vh; font-size: clamp(14px, 1.6vw, 18px); letter-spacing: .5em; animation: breathe 2.4s ease-in-out infinite; text-shadow: 0 2px 8px rgba(0,0,0,.7); }
.title .hint { position: absolute; bottom: 5.5vh; font-size: 12px; letter-spacing: .2em; opacity: .62; text-align: center; line-height: 1.9; text-shadow: 0 1px 4px rgba(0,0,0,.8); }
@keyframes breathe { 50% { opacity: .35; } }
.loading { position: absolute; inset: 0; background: #0b100c; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 18px; transition: opacity 1.2s ease; }
.loading.off { opacity: 0; }
.loading b { font-weight: 400; letter-spacing: .6em; font-size: 15px; opacity: .8; }
.loading .bar { width: 180px; height: 1px; background: rgba(244,236,216,.18); }
.loading .bar i { display: block; height: 100%; width: 0; background: #e9c66b; transition: width .4s ease; }
.pause { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; background: rgba(8,12,9,.55); backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px); opacity: 0; transition: opacity .3s; pointer-events: none; }
.pause.on { opacity: 1; pointer-events: auto; }
.pause { overflow-y: auto; align-items: safe center; }
.pause .inner { text-align: center; min-width: min(420px, 86vw); }
.pause h3 { font-weight: 500; font-size: 30px; letter-spacing: .6em; margin: 0 0 6px .6em; }
.pause .rule { height: 1px; background: linear-gradient(90deg, transparent, #e9c66b, transparent); margin: 12px 0 22px; }
.pause .row { display: flex; align-items: center; justify-content: space-between; gap: 24px; padding: 9px 4px; font-size: 16px; letter-spacing: .2em; }
.pause .opts { display: flex; gap: 16px; }
.pause .opt { cursor: pointer; opacity: .5; padding: 2px 4px; border-bottom: 1px solid transparent; transition: opacity .2s, border-color .2s; }
.pause .opt:hover { opacity: .85; }
.pause .opt.sel { opacity: 1; border-bottom-color: #e9c66b; }
.pause .resume { margin-top: 26px; cursor: pointer; letter-spacing: .5em; font-size: 17px; opacity: .9; }
.pause .resume:hover { color: #f3d98e; }
.pause .keys { margin-top: 22px; font-size: 12.5px; line-height: 2; letter-spacing: .14em; opacity: .65; }
.ending { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; opacity: 0; transition: opacity 2.5s ease; pointer-events: none;
  background: radial-gradient(ellipse at 50% 50%, rgba(8,14,10,.25) 0%, rgba(8,14,10,.72) 100%); }
.ending.on { opacity: 1; pointer-events: auto; }
.ending h2 { font-weight: 500; font-size: clamp(34px, 6vw, 70px); letter-spacing: .4em; margin: 0 0 0 .4em; text-shadow: 0 4px 24px rgba(0,0,0,.6); }
.ending p { font-size: 16px; line-height: 2.2; letter-spacing: .16em; opacity: .92; margin: 18px 0 0; text-shadow: 0 2px 8px rgba(0,0,0,.7); }
.ending .again { margin-top: 30px; letter-spacing: .5em; font-size: 15px; cursor: pointer; animation: breathe 2.4s ease-in-out infinite; }
.boss { position: absolute; left: 50%; bottom: 7.5%; width: min(520px, 70vw); transform: translateX(-50%); text-align: center; opacity: 0; transition: opacity .8s; text-shadow: 0 1px 4px rgba(0,0,0,.8); }
.boss.on { opacity: 1; }
.boss b { display: block; font-weight: 500; font-size: 15px; letter-spacing: .5em; margin-bottom: 7px; padding-left: .5em; }
.boss .bar { height: 7px; background: rgba(14,18,15,.6); box-shadow: 0 0 0 1px rgba(233,198,107,.6); padding: 1.5px; }
.boss .bar i { display: block; height: 100%; width: 100%; background: linear-gradient(90deg, #d9853a, #f0d68c); transition: width .25s ease; }
.rotate { position: absolute; inset: 0; background: #0b100c; display: none; align-items: center; justify-content: center; flex-direction: column; gap: 14px; letter-spacing: .4em; font-size: 16px; pointer-events: auto; }
.rotate i { width: 46px; height: 76px; border: 2px solid #e9c66b; border-radius: 8px; animation: turn 2.4s ease-in-out infinite; }
@keyframes turn { 0%, 20% { transform: rotate(0); } 60%, 100% { transform: rotate(-90deg); } }
@media (orientation: portrait) and (pointer: coarse) { .rotate { display: flex; } }
.touch { position: absolute; inset: 0; display: none; }
.touch.on { display: block; }
.stick { position: absolute; left: max(26px, env(safe-area-inset-left)); bottom: max(26px, env(safe-area-inset-bottom)); width: 132px; height: 132px; border-radius: 50%; border: 1.5px solid rgba(244,236,216,.35); background: rgba(16,22,16,.22); pointer-events: auto; touch-action: none; }
.stick i { position: absolute; left: 50%; top: 50%; width: 54px; height: 54px; margin: -27px; border-radius: 50%; background: rgba(244,236,216,.5); box-shadow: 0 2px 8px rgba(0,0,0,.35); }
.tbtn { position: absolute; width: 70px; height: 70px; border-radius: 50%; border: 1.5px solid rgba(244,236,216,.5); background: rgba(16,22,16,.3); pointer-events: auto; touch-action: none; display: flex; align-items: center; justify-content: center; font-size: 15px; letter-spacing: .1em; }
.tbtn:active, .tbtn.down { background: rgba(233,198,107,.4); }
.tbtn.atk { right: max(26px, env(safe-area-inset-right)); bottom: max(54px, env(safe-area-inset-bottom)); width: 84px; height: 84px; }
.tbtn.rol { right: calc(max(26px, env(safe-area-inset-right)) + 96px); bottom: max(26px, env(safe-area-inset-bottom)); }
.tbtn.act { right: calc(max(26px, env(safe-area-inset-right)) + 30px); bottom: calc(max(54px, env(safe-area-inset-bottom)) + 98px); }
.tbtn.pse { right: max(18px, env(safe-area-inset-right)); top: 62px; width: 40px; height: 40px; font-size: 13px; }
.toast { position: absolute; left: max(24px, env(safe-area-inset-left)); bottom: max(28px, env(safe-area-inset-bottom)); display: flex; flex-direction: column-reverse; gap: 8px; }
.toast div { font-size: 15px; letter-spacing: .14em; padding: 7px 26px 7px 14px; opacity: 0; transform: translateX(-14px); transition: opacity .5s, transform .5s; border-left: 2px solid #e9c66b;
  background: linear-gradient(90deg, rgba(10,16,12,.62), rgba(10,16,12,0)); text-shadow: 0 1px 4px rgba(0,0,0,.8); }
.toast div.on { opacity: 1; transform: none; }
.toast b { font-weight: 500; color: #f3d98e; margin-left: .5em; }
.touch.on ~ .fishing { width: min(420px, 100vw - 390px); }
.touch.on ~ .toast { bottom: auto; top: 96px; }
.title .choices { position: absolute; bottom: 13.5vh; display: none; flex-direction: column; align-items: center; gap: 6px; }
.title.saved .choices { display: flex; } .title.saved .start { display: none; }
.title .choice { cursor: pointer; font-size: clamp(15px, 1.7vw, 19px); letter-spacing: .5em; padding: 7px 26px 7px calc(26px + .5em); opacity: .55; transition: opacity .2s; text-shadow: 0 2px 8px rgba(0,0,0,.8); position: relative; }
.title .choice.sel { opacity: 1; }
.title .choice.sel::before, .title .choice.sel::after { content: "◆"; font-size: 9px; color: #e9c66b; position: absolute; top: 50%; transform: translateY(-50%); letter-spacing: 0; }
.title .choice.sel::before { left: 4px; } .title .choice.sel::after { right: 4px; }
.title .choice small { display: block; font-size: 11.5px; letter-spacing: .2em; opacity: .7; margin-top: 3px; text-align: center; }
.fishing { position: absolute; left: 50%; bottom: 6%; width: min(420px, 74vw); transform: translate(-50%, 10px); opacity: 0; transition: opacity .25s, transform .25s; text-align: center; text-shadow: 0 1px 4px rgba(0,0,0,.8); }
.fishing.on { opacity: 1; transform: translate(-50%, 0); }
.fishing .msg { font-size: 16px; letter-spacing: .22em; margin-bottom: 12px; min-height: 1.4em; }
.fishing.reel .msg { font-size: 13px; opacity: .85; }
.fishing .track { position: relative; height: 26px; opacity: 0; transition: opacity .2s; background: linear-gradient(180deg, rgba(18,48,56,.82), rgba(28,80,88,.82)); box-shadow: 0 0 0 1px rgba(233,198,107,.65), 0 0 0 4px rgba(14,18,15,.45); border-radius: 13px; overflow: hidden; }
.fishing.reel .track { opacity: 1; }
.fishing .zone { position: absolute; top: 2px; bottom: 2px; border-radius: 11px; background: linear-gradient(180deg, rgba(243,221,150,.9), rgba(206,164,82,.85)); box-shadow: 0 0 10px rgba(243,221,150,.35); }
.fishing .mark { position: absolute; top: 50%; width: 34px; height: 20px; margin: -10px 0 0 -17px; }
.fishing .mark svg { width: 100%; height: 100%; display: block; }
.fishing .prog { height: 4px; margin: 9px 14px 0; background: rgba(14,18,15,.6); opacity: 0; box-shadow: 0 0 0 1px rgba(244,236,216,.25); }
.fishing.reel .prog { opacity: 1; }
.fishing .prog i { display: block; height: 100%; width: 0; background: linear-gradient(90deg, #7fd6c4, #d9ee8a); }
.fishing.bite .msg { font-size: 30px; color: #f3d98e; animation: bitepop .28s cubic-bezier(.3,1.8,.5,1); }
@keyframes bitepop { 0% { transform: scale(.4); } }
.item .art { width: 210px; height: 120px; margin: 0 auto 4px; display: none; filter: drop-shadow(0 4px 12px rgba(0,0,0,.5)); }
.item.pic .art { display: block; } .item .art svg { width: 100%; height: 100%; }
.pause .book { cursor: pointer; letter-spacing: .34em; font-size: 16px; padding: 12px 4px 4px; opacity: .9; }
.pause .book:hover { color: #f3d98e; }
.journal { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; background: rgba(8,12,9,.6); backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px); opacity: 0; transition: opacity .3s; pointer-events: none; }
.journal.on { opacity: 1; pointer-events: auto; }
.journal .bk { position: relative; width: min(1000px, 94vw); height: min(620px, 82vh); margin-top: 18px; display: grid; grid-template-columns: 1fr 1fr; color: #463523; transform: translateY(14px) rotate(-.4deg); transition: transform .4s cubic-bezier(.2,1.1,.4,1);
  background: radial-gradient(ellipse at 20% 15%, rgba(255,250,228,.9), rgba(255,250,228,0) 55%), linear-gradient(90deg, #ead9b2 0%, #f1e4c4 30%, #e6d4aa 47.5%, #c9b182 50%, #e6d4aa 52.5%, #f1e4c4 72%, #e6d3a8 100%);
  box-shadow: 0 0 0 9px #5b3f2a, 0 0 0 11px #37261a, 0 26px 70px rgba(0,0,0,.6), inset 0 0 60px rgba(120,84,40,.28); border-radius: 3px; }
.journal.on .bk { transform: rotate(-.4deg); }
.journal .pg { padding: 26px 34px 22px; overflow-y: auto; overflow-x: hidden; scrollbar-width: thin; scrollbar-color: rgba(120,84,40,.4) transparent; min-height: 0; }
.journal h4 { margin: 0 0 4px; font-weight: 600; font-size: 19px; letter-spacing: .34em; color: #6b3f26; }
.journal h4 span { float: right; font-size: 13px; letter-spacing: .08em; opacity: .75; margin-top: 5px; }
.journal .ln { height: 1px; background: linear-gradient(90deg, rgba(107,63,38,.65), rgba(107,63,38,.05)); margin: 0 0 12px; }
.journal .q { margin: 0 0 12px; padding-left: 24px; position: relative; font-size: 14px; line-height: 1.7; letter-spacing: .05em; }
.journal .q b { font-weight: 600; font-size: 15px; letter-spacing: .1em; }
.journal .q::before { content: ""; position: absolute; left: 2px; top: 8px; width: 9px; height: 9px; border: 1.5px solid #8a5a36; transform: rotate(45deg); }
.journal .q.ok { opacity: .6; } .journal .q.ok::before { background: #8a5a36; }
.journal .q em { font-style: normal; color: #9a4a2c; margin-left: .5em; }
.journal .none { font-size: 14px; opacity: .6; letter-spacing: .1em; line-height: 1.9; }
.journal .ech { list-style: none; margin: 0 0 18px; padding: 0; font-size: 13.5px; line-height: 1.85; letter-spacing: .03em; }
.journal .ech li { padding-left: 20px; position: relative; } .journal .ech li::before { content: ""; position: absolute; left: 1px; top: .55em; width: 9px; height: 9px; border-radius: 50%; border: 1.5px solid #6f8f7e; }
.journal .ech li.ok::before { background: #5fa892; box-shadow: 0 0 6px rgba(95,168,146,.7); }
.journal .ech li.no { opacity: .62; }
.journal .fg { display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px 10px; }
.journal .fc { text-align: center; font-size: 13px; letter-spacing: .12em; line-height: 1.45; } .journal .fc svg { width: 100%; max-height: 62px; display: block; } .journal .fc small { display: block; font-size: 11px; opacity: .7; letter-spacing: .04em; min-height: 1.4em; }
.journal .x { position: absolute; right: 0; top: -46px; font-size: 14px; letter-spacing: .3em; cursor: pointer; color: #f4ecd8; opacity: .85; padding: 6px; }
@media (max-height: 520px) { .journal .bk { height: 80vh; margin-top: 30px; } .journal .pg { padding: 14px 22px; } .journal .x { top: -44px; } .title .choices { bottom: 9vh; gap: 0; } .title .hint { bottom: 1.5vh; }
  .pause h3 { font-size: 22px; margin-bottom: 0; } .pause .rule { margin: 6px 0 8px; } .pause .row { padding: 5px 4px; } .pause .resume { margin-top: 12px; } .pause .keys { margin-top: 10px; font-size: 11.5px; line-height: 1.7; } }
@media (max-height: 520px) { .dialog .text { min-height: 2.6em; line-height: 1.6; } .area { top: 10%; } }
${MENU_CSS}
.lv { font-size: 14px; letter-spacing: .06em; text-shadow: 0 1px 3px rgba(0,0,0,.6); margin-left: 6px; min-width: 46px; }
.lv i { display: block; height: 3px; margin-top: 3px; background: rgba(14,18,15,.6); box-shadow: 0 0 0 1px rgba(244,236,216,.3); }
.lv i u { display: block; height: 100%; background: #e9c66b; width: 0; }
.lv.up { color: #f3d98e; }
.quick { position: absolute; right: max(22px, env(safe-area-inset-right)); top: 66px; display: flex; align-items: center; gap: 7px; font-size: 14px; letter-spacing: .06em; text-shadow: 0 1px 4px rgba(0,0,0,.8); }
.quick svg { width: 28px; height: 28px; filter: drop-shadow(0 2px 3px rgba(10,20,10,.55)); }
.quick.zero { opacity: .45; }
#ui.tch .quick { right: calc(max(18px, env(safe-area-inset-right)) + 52px); }
#ui.tch .quick .keycap { display: none; }
.track { position: absolute; left: max(24px, env(safe-area-inset-left)); top: 86px; font-size: 13.5px; letter-spacing: .08em; max-width: 46vw; text-shadow: 0 1px 4px rgba(0,0,0,.75), 0 0 12px rgba(0,0,0,.4); opacity: 0; transition: opacity .5s; }
.track.on { opacity: .92; }
.objective, .track { padding: 2px 26px 2px 6px; margin-left: -6px; background: linear-gradient(90deg, rgba(10,16,12,.5), rgba(10,16,12,0)); }
.track::before { content: "◇"; font-size: 9px; margin-right: 8px; color: #e9c66b; vertical-align: 1px; }
.guide { position: absolute; left: 0; top: 0; width: 0; height: 0; opacity: 0; transition: opacity .3s; }
.guide.on { opacity: .95; }
.guide i { position: absolute; left: -16px; top: -16px; width: 32px; height: 32px; filter: drop-shadow(0 1px 3px rgba(0,0,0,.7)); }
.guide i svg { width: 100%; height: 100%; display: block; }
.guide span { position: absolute; left: -40px; width: 80px; top: 17px; text-align: center; font-size: 13px; text-shadow: 0 1px 3px #000; }
.tbtn.itm { right: calc(max(26px, env(safe-area-inset-right)) + 112px); bottom: calc(max(26px, env(safe-area-inset-bottom)) + 86px); width: 56px; height: 56px; }
.tbtn.bag { right: max(18px, env(safe-area-inset-right)); top: 112px; width: 40px; height: 40px; font-size: 13px; }
.touch.on ~ .toast { top: 124px; }
`;

const LEAF_SVG = `<svg class="leaf" viewBox="0 0 32 32"><path d="M16 29C7 23 3.5 15 6.5 8.5 9 3.5 14 3 16 6c2-3 7-2.5 9.500 2.500C28.500 15 25 23 16 29z" fill="rgba(20,28,20,.55)" stroke="#f4ecd8" stroke-width="1.6" stroke-linejoin="round"/><g class="fill"><path d="M16 27.200C8.500 22 5.600 15 8 9.500 10 5.200 14.200 5 16 8c1.800-3 6-2.800 8 1.500 2.400 5.500-.500 12.500-8 17.700z" fill="url(#lg)"/><path d="M16 9.500V25M16 14l-4-3M16 18l4.500-3.500M16 21l-3.500-2.500" stroke="rgba(255,255,240,.55)" stroke-width="1.100" fill="none" stroke-linecap="round"/></g></svg>`;
const RUNE_PATHS = [
  `<path d="M17 28V7M17 19l-6-6M17 14l6-6M17 24l6-5.500" /><path d="M9.500 24.500A11 11 0 1 1 24.500 24.500" />`,
  `<path d="M7 20c3-4 6 4 10 0s5 0 9 0M7 26c3-4 6 4 10 0s5 0 9 0"/><path d="M17 5c-5 6-3 10 0 10s5-4 0-10z"/>`,
  `<path d="M8 26h18V8H8v12h12v-6h-6"/>`,
];

export interface JournalData {
  time: string;
  quests: Array<{ title: string; text: string; count?: string; done: boolean }>;
  echoes: boolean[];
  /** the camp-side notebook has been found: show where unheard stones stand */
  hints: boolean;
  /** best catch per species in cm, 0 = never caught */
  fish: number[];
}
export interface DialogLine {
  who?: string;
  text: string;
}

export class UI {
  root: HTMLElement;
  private hud: HTMLElement;
  private hearts: HTMLElement;
  private runesEl: HTMLElement;
  private dewEl: HTMLElement;
  private objectiveEl: HTMLElement;
  private promptEl: HTMLElement;
  private areaEl: HTMLElement;
  private dialogEl: HTMLElement;
  private itemEl: HTMLElement;
  private barsEl: HTMLElement;
  private fadeEl: HTMLElement;
  private titleEl: HTMLElement;
  private loadingEl: HTMLElement;
  private pauseEl: HTMLElement;
  private endingEl: HTMLElement;
  private touchEl: HTMLElement;
  private bossEl!: HTMLElement;
  private lastHealth = -1;
  private areaTimer = 0;
  dialogActive = false;
  paused = false;
  onQuality?: (q: 'low' | 'medium' | 'high') => void;
  onVolume?: (v: number) => void;
  onDifficulty?: (id: string) => void;
  onGuide?: (on: boolean) => void;
  menu!: Menu;
  onPause?: (p: boolean) => void;
  onBlip?: () => void;
  onJournal?: () => void;
  onTitle?: () => void;
  journalOpen = false;
  /** title menu cursor: 0 continue, 1 new game */
  titleChoice = 0;
  private journalEl: HTMLElement;
  private toastEl: HTMLElement;
  private fishEl: HTMLElement;
  private typing: { full: string; shown: number; t: number; resolve: () => void; done: boolean } | null = null;
  private dialogQueue: DialogLine[] = [];
  private dialogResolve: (() => void) | null = null;

  constructor(private input: Input) {
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);
    const root = (this.root = document.getElementById('ui') as HTMLElement);
    root.innerHTML = `
<svg width="0" height="0" style="position:absolute"><defs><linearGradient id="lg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#d9ee8a"/><stop offset=".55" stop-color="#7fc257"/><stop offset="1" stop-color="#3f8f4a"/></linearGradient></defs></svg>
<div class="hud">
  <div class="hearts"></div>
  <div class="runes">${RUNE_PATHS.map((p) => `<svg class="rune" viewBox="0 0 34 34" fill="none" stroke="#bff5e3" stroke-width="2.200" stroke-linecap="round" stroke-linejoin="round"><circle cx="17" cy="17" r="15.500" stroke="rgba(244,236,216,.55)" stroke-width="1.200" fill="rgba(20,28,24,.45)"/>${p}</svg>`).join('')}<div class="dew"><i></i><span>0</span></div><div class="lv"><span>Lv 1</span><i><u></u></i></div></div>
  <div class="quick zero"><svg viewBox="0 0 32 32"></svg><span></span><span class="keycap">Q</span></div>
  <div class="track"></div>
  <div class="guide"><i><svg viewBox="0 0 22 22"><path d="M11 1l7 16-7-4-7 4z" fill="#ffd76a" stroke="#3a2810" stroke-width="1.400" stroke-linejoin="round"/></svg></i><span></span></div>
  <div class="objective"></div>
  <div class="prompt"><span class="keycap">E</span><span class="ptext"></span></div>
</div>
<div class="area"><h2></h2><div class="rule"></div><p></p></div>
<div class="item"><div class="art"></div><small>获 得</small><b></b><span></span></div>
<div class="bars"><i></i><i></i></div>
<div class="boss"><b></b><div class="bar"><i></i></div></div>
<div class="dialog"><div class="who"></div><div class="text"></div><div class="more">▼</div></div>
<div class="touch"><div class="stick"><i></i></div><div class="tbtn atk">斩</div><div class="tbtn rol">闪</div><div class="tbtn act">触</div><div class="tbtn pse">Ⅱ</div><div class="tbtn itm">药</div><div class="tbtn bag">囊</div></div>
<div class="toast"></div>
<div class="fishing"><div class="msg"></div><div class="track"><div class="zone"></div><div class="mark"></div></div><div class="prog"><i></i></div></div>
<div class="ending"><h2>泉 音 复 苏</h2><p></p><div class="again">— 继续在山谷中漫步 —</div></div>
<div class="pause"><div class="inner"><h3>小 憩</h3><div class="rule"></div>
  <div class="row"><span>画质</span><span class="opts" data-k="q"><span class="opt" data-v="low">简</span><span class="opt" data-v="medium">中</span><span class="opt" data-v="high">精</span></span></div>
  <div class="row"><span>音量</span><span class="opts" data-k="v"><span class="opt" data-v="0">静</span><span class="opt" data-v="0.4">轻</span><span class="opt" data-v="0.7">中</span><span class="opt" data-v="1">满</span></span></div>
  <div class="row"><span>难度</span><span class="opts" data-k="d">${DIFFICULTIES.map((d) => `<span class="opt" data-v="${d.id}">${d.name}</span>`).join('')}</span></div>
  <div class="row"><span>金色指引</span><span class="opts" data-k="g"><span class="opt" data-v="0">关</span><span class="opt" data-v="1">开</span></span></div>
  <div class="book">翻 开 旅 行 手 记</div>
  <div class="resume">继 续 旅 程</div>
  <div class="keys">移动 WASD / 方向键 · 挥剑 空格 / J · 翻滚 Shift / K · 互动 E<br/>用药 Q · 行囊 B · 手记 Tab<br/>手柄：左摇杆移动 · A 挥剑 · B 翻滚 · Y 互动 · LB 用药 · LT 行囊 · Back 手记<br/>旅程会自动保存</div>
</div></div>
<div class="journal"><div class="bk"><div class="x">合 上 ✕</div><div class="pg l"></div><div class="pg r"></div></div></div>
<div class="title"><h1>苔溪谷</h1><div class="rule"></div><div class="sub">MOSSBROOK · 微缩幻想冒险</div><div class="start">轻 触 或 按 任 意 键 启 程</div><div class="choices"><div class="choice sel" data-c="0">继续旅程<small></small></div><div class="choice" data-c="1">新的旅程</div></div><div class="hint">WASD 移动 · 空格 挥剑 · Shift 翻滚 · E 互动 · Tab 手记 · Esc 小憩</div></div>
<div class="fade"></div>
<div class="rotate"><i></i><span>请 横 屏 游 玩</span></div>
<div class="loading"><b>苔 溪 谷</b><div class="bar"><i></i></div></div>`;
    const q = <T extends HTMLElement>(s: string) => root.querySelector(s) as T;
    this.hud = q('.hud'); this.hearts = q('.hearts'); this.runesEl = q('.runes'); this.dewEl = q('.dew span'); this.objectiveEl = q('.objective');
    this.promptEl = q('.prompt'); this.areaEl = q('.area'); this.dialogEl = q('.dialog'); this.itemEl = q('.item'); this.barsEl = q('.bars');
    this.fadeEl = q('.fade'); this.titleEl = q('.title'); this.loadingEl = q('.loading'); this.pauseEl = q('.pause'); this.endingEl = q('.ending'); this.touchEl = q('.touch');
    this.bossEl = q('.boss');

    // pause menu wiring
    this.pauseEl.querySelectorAll<HTMLElement>('.opt').forEach((el) =>
      el.addEventListener('click', () => {
        const k = el.parentElement!.dataset.k, v = el.dataset.v!;
        el.parentElement!.querySelectorAll('.opt').forEach((o) => o.classList.toggle('sel', o === el));
        if (k === 'q') this.onQuality?.(v as 'low' | 'medium' | 'high');
        else if (k === 'v') this.onVolume?.(+v);
        else if (k === 'd') this.onDifficulty?.(v);
        else this.onGuide?.(v === '1');
      }),
    );
    q('.resume').addEventListener('click', () => this.setPaused(false));
    this.journalEl = q('.journal');
    this.toastEl = q('.toast');
    this.fishEl = q('.fishing');
    q('.book').addEventListener('click', () => this.onJournal?.());
    this.journalEl.addEventListener('click', (e) => { const t = e.target as HTMLElement; if (t === this.journalEl || t.classList.contains('x')) this.onJournal?.(); });
    this.titleEl.addEventListener('click', (e) => {
      const c = (e.target as HTMLElement).closest<HTMLElement>('.choice');
      if (c) { if (+c.dataset.c! !== this.titleChoice) this.setTitleChoice(+c.dataset.c!); this.onTitle?.(); } else if (!this.titleEl.classList.contains('saved')) this.onTitle?.();
    });
    this.dialogEl.addEventListener('pointerdown', () => this.input.touchPress('interact', true));
    this.dialogEl.addEventListener('pointerup', () => this.input.touchPress('interact', false));
    this.menu = new Menu(root, input);
    this.setupTouch();
  }

  private setupTouch() {
    const stick = this.touchEl.querySelector('.stick') as HTMLElement, knob = stick.querySelector('i') as HTMLElement;
    let id = -1;
    const move = (e: PointerEvent) => {
      const r = stick.getBoundingClientRect();
      let x = (e.clientX - (r.left + r.width / 2)) / (r.width / 2), y = (e.clientY - (r.top + r.height / 2)) / (r.height / 2);
      const l = Math.hypot(x, y);
      if (l > 1) { x /= l; y /= l; }
      knob.style.transform = `translate(${x * 40}px, ${y * 40}px)`;
      const m = Math.hypot(x, y);
      const k = m < 0.18 ? 0 : Math.min(1, (m - 0.18) / 0.6) / (m || 1);
      this.input.setTouchMove(x * k, -y * k, true);
    };
    stick.addEventListener('pointerdown', (e) => { id = e.pointerId; stick.setPointerCapture(id); move(e); });
    stick.addEventListener('pointermove', (e) => { if (e.pointerId === id) move(e); });
    const end = (e: PointerEvent) => { if (e.pointerId !== id) return; id = -1; knob.style.transform = ''; this.input.setTouchMove(0, 0, false); };
    stick.addEventListener('pointerup', end);
    stick.addEventListener('pointercancel', end);
    const btn = (sel: string, a: Action) => {
      const el = this.touchEl.querySelector(sel) as HTMLElement;
      el.addEventListener('pointerdown', (e) => { e.preventDefault(); el.classList.add('down'); this.input.touchPress(a, true); });
      const up = () => { el.classList.remove('down'); this.input.touchPress(a, false); };
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
      el.addEventListener('pointerleave', up);
    };
    btn('.atk', 'attack'); btn('.rol', 'roll'); btn('.act', 'interact'); btn('.pse', 'pause'); btn('.itm', 'item'); btn('.bag', 'bag');
    const enable = () => { this.touchEl.classList.add('on'); this.root.classList.add('tch'); };
    if (matchMedia('(pointer: coarse)').matches) enable();
    window.addEventListener('touchstart', enable, { once: true, passive: true });
  }

  // ------------------------------------------------------------ loading / title / fade
  setLoading(p: number) {
    (this.loadingEl.querySelector('.bar i') as HTMLElement).style.width = `${Math.round(p * 100)}%`;
  }
  hideLoading() {
    this.loadingEl.classList.add('off');
    setTimeout(() => this.loadingEl.remove(), 1400);
  }
  showTitle(on: boolean, saveNote: string | null = null) {
    this.titleEl.classList.toggle('on', on);
    if (!on) return;
    this.titleEl.classList.toggle('saved', saveNote !== null);
    (this.titleEl.querySelector('.choice small') as HTMLElement).textContent = saveNote ?? '';
  }
  titleWarn(text: string) {
    (this.titleEl.querySelectorAll('.choice')[1] as HTMLElement).textContent = text;
  }
  setTitleChoice(i: number) {
    this.titleChoice = i;
    (this.titleEl.querySelectorAll('.choice')[1] as HTMLElement).textContent = '新的旅程';
    this.titleEl.querySelectorAll('.choice').forEach((c, k) => c.classList.toggle('sel', k === i));
  }
  showHud(on: boolean) {
    this.hud.classList.toggle('on', on);
  }
  fade(opacity: number, seconds = 1): Promise<void> {
    this.fadeEl.style.transitionDuration = `${seconds}s`;
    this.fadeEl.style.opacity = String(opacity);
    return new Promise((r) => setTimeout(r, seconds * 1000));
  }
  letterbox(on: boolean) {
    this.barsEl.classList.toggle('on', on);
  }

  // ------------------------------------------------------------ hud
  setHealth(cur: number, max: number) {
    if (this.hearts.children.length !== max) {
      this.hearts.innerHTML = Array.from({ length: max }, () => LEAF_SVG).join('');
    }
    Array.from(this.hearts.children).forEach((el, i) => {
      const was = !el.classList.contains('empty');
      const now = i < cur;
      el.classList.toggle('empty', !now);
      el.classList.toggle('low', cur <= 1 && now && max > 1);
      if (now !== was && this.lastHealth >= 0) {
        el.classList.add('pop');
        setTimeout(() => el.classList.remove('pop'), 260);
      }
    });
    this.lastHealth = cur;
  }
  setRunes(have: boolean[]) {
    this.runesEl.querySelectorAll('.rune').forEach((el, i) => el.classList.toggle('on', !!have[i]));
  }
  setDew(n: number) {
    this.dewEl.textContent = String(n);
  }
  objective(text: string | null) {
    if (text) this.objectiveEl.textContent = text;
    this.objectiveEl.classList.toggle('on', !!text);
  }
  prompt(text: string | null) {
    if (text) {
      (this.promptEl.querySelector('.ptext') as HTMLElement).textContent = text;
      (this.promptEl.querySelector('.keycap') as HTMLElement).textContent = this.input.usingTouch ? '触' : this.input.usingPad ? 'Y' : 'E';
    }
    this.promptEl.classList.toggle('on', !!text && !this.dialogActive);
  }
  /** label of a key for the device in use */
  key(a: 'bag' | 'item' | 'interact'): string {
    const names = { bag: ['「囊」', 'LT', 'B 键'], item: ['「药」', 'LB', 'Q 键'], interact: ['「触」', 'Y', 'E 键'] }[a];
    return names[this.input.usingTouch ? 0 : this.input.usingPad ? 1 : 2];
  }
  async openMenu(o: MenuOpts) {
    this.dialogActive = true;
    this.promptEl.classList.remove('on');
    await this.menu.open(o);
    this.dialogActive = false;
  }
  setQuick(icon: string, name: string, n: number) {
    const el = this.hud.querySelector('.quick') as HTMLElement;
    el.classList.toggle('zero', !n);
    (el.querySelector('svg') as SVGElement).innerHTML = icon;
    (el.querySelector('span') as HTMLElement).textContent = `${name} ×${n}`;
    (el.querySelector('.keycap') as HTMLElement).textContent = this.input.usingPad ? 'LB' : 'Q';
  }
  setLevel(lv: number, frac: number, points: number) {
    const el = this.hud.querySelector('.lv') as HTMLElement;
    el.classList.toggle('up', points > 0);
    (el.querySelector('span') as HTMLElement).textContent = `Lv ${lv}${points > 0 ? ' ◆' : ''}`;
    (el.querySelector('u') as HTMLElement).style.width = `${Math.round(frac * 100)}%`;
  }
  setTrack(text: string | null) {
    const el = this.hud.querySelector('.track') as HTMLElement;
    if (text) el.textContent = text;
    el.classList.toggle('on', !!text);
  }
  /** x, y in pixels; angle null = on screen (point down at it), else edge arrow */
  guide(x = 0, y = 0, angle: number | null = null, dist = 0) {
    const el = this.hud.querySelector('.guide') as HTMLElement;
    el.classList.toggle('on', dist > 0);
    if (!dist) return;
    el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    (el.querySelector('i') as HTMLElement).style.transform = `rotate(${angle === null ? 180 : angle}deg)`;
    const t = `${Math.round(dist)} 步`, sp = el.querySelector('span') as HTMLElement;
    if (sp.textContent !== t) sp.textContent = t;
  }
  showArea(title: string, sub: string) {
    (this.areaEl.querySelector('h2') as HTMLElement).textContent = title;
    (this.areaEl.querySelector('p') as HTMLElement).textContent = sub;
    this.areaEl.classList.add('on');
    this.areaTimer = 3.6;
  }
  async itemGet(title: string, desc: string, hold = 2.8, art = ''): Promise<void> {
    (this.itemEl.querySelector('.art') as HTMLElement).innerHTML = art;
    this.itemEl.classList.toggle('pic', !!art);
    (this.itemEl.querySelector('b') as HTMLElement).textContent = title;
    (this.itemEl.querySelector('span') as HTMLElement).innerHTML = desc;
    this.itemEl.classList.add('on');
    await new Promise((r) => setTimeout(r, hold * 1000));
    this.itemEl.classList.remove('on');
  }
  /** Small ink note in the corner (side-quest progress). */
  toast(text: string, em = '') {
    const d = document.createElement('div');
    d.textContent = text;
    if (em) { const b = document.createElement('b'); b.textContent = em; d.appendChild(b); }
    this.toastEl.prepend(d);
    while (this.toastEl.children.length > 3) this.toastEl.lastElementChild!.remove();
    requestAnimationFrame(() => d.classList.add('on'));
    setTimeout(() => { d.classList.remove('on'); setTimeout(() => d.remove(), 600); }, 3400);
  }
  /** Fishing overlay. state null hides it. */
  fishing(state: null | 'wait' | 'bite' | 'reel', msg = '', zone = 0, width = 0.3, mark = 0, prog = 0) {
    const el = this.fishEl;
    el.classList.toggle('on', state !== null);
    el.classList.toggle('bite', state === 'bite');
    el.classList.toggle('reel', state === 'reel');
    if (!state) return;
    const m = el.querySelector('.msg') as HTMLElement;
    if (m.textContent !== msg) m.textContent = msg;
    if (state !== 'reel') return;
    const z = el.querySelector('.zone') as HTMLElement, k = el.querySelector('.mark') as HTMLElement;
    if (!k.firstChild) k.innerHTML = '<svg viewBox="0 0 34 20"><path d="M3 10C8 3 18 2 25 9l7-6c-1 5-1 9 0 14l-7-6C18 18 8 17 3 10z" fill="#12262b" stroke="#e9f6ee" stroke-width="1.400" stroke-linejoin="round"/><circle cx="9" cy="9" r="1.500" fill="#e9f6ee"/></svg>';
    z.style.left = `${zone * (1 - width) * 100}%`;
    z.style.width = `${width * 100}%`;
    k.style.left = `${4 + mark * 92}%`;
    (el.querySelector('.prog i') as HTMLElement).style.width = `${Math.round(prog * 100)}%`;
  }
  journal(open: boolean, d?: JournalData) {
    this.journalOpen = open;
    this.journalEl.classList.toggle('on', open);
    if (!open || !d) return;
    const L = this.journalEl.querySelector('.pg.l') as HTMLElement, R = this.journalEl.querySelector('.pg.r') as HTMLElement;
    L.innerHTML = `<h4>旅途<span>${d.time}</span></h4><div class="ln"></div>` + d.quests.map((q) => `<div class="q${q.done ? ' ok' : ''}"><b>${q.title}</b>${q.count ? `<em>${q.count}</em>` : ''}<br/>${q.text}</div>`).join('')
      + (d.quests.length < 2 ? '<div class="none">还空着大半页。<br/>和村里人多聊聊，也许会有事可做。</div>' : '');
    const rung = d.echoes.filter(Boolean).length, caught = d.fish.filter((x) => x > 0).length;
    R.innerHTML = `<h4>回音石<span>${rung} / ${ECHOES.length}</span></h4><div class="ln"></div>`
      + `<ul class="ech">${ECHOES.map((e, i) => (d.echoes[i] ? `<li class="ok">${e.line}</li>` : `<li class="no">${d.hints ? e.hint : '……还没有听见。'}</li>`)).join('')}</ul>`
      + `<h4>镜湖鱼谱<span>${caught} / ${FISH.length}</span></h4><div class="ln"></div><div class="fg">${FISH.map((f, i) => `<div class="fc">${fishSvg(i, d.fish[i] > 0)}${d.fish[i] > 0 ? f.name : '？？？'}<small>${d.fish[i] > 0 ? `最大 ${d.fish[i]} cm` : f.odds[0] ? '白天常见' : f.odds[1] ? '黄昏时分' : '月夜里'}</small></div>`).join('')}</div>`;
    L.scrollTop = R.scrollTop = 0;
  }
  boss(name: string | null, frac: number) {
    this.bossEl.classList.toggle('on', !!name);
    if (name) {
      (this.bossEl.querySelector('b') as HTMLElement).textContent = name;
      (this.bossEl.querySelector('.bar i') as HTMLElement).style.width = `${Math.round(frac * 100)}%`;
    }
  }
  showEnding(text: string) {
    (this.endingEl.querySelector('p') as HTMLElement).innerHTML = text;
    this.endingEl.classList.add('on');
    const again = this.endingEl.querySelector('.again') as HTMLElement;
    return new Promise<void>((res) => {
      const done = () => { this.endingEl.classList.remove('on'); window.removeEventListener('keydown', done); res(); };
      setTimeout(() => { again.addEventListener('click', done, { once: true }); window.addEventListener('keydown', done); this.endingEl.addEventListener('pointerdown', done, { once: true }); }, 2500);
    });
  }

  // ------------------------------------------------------------ dialogue
  dialog(lines: DialogLine[]): Promise<void> {
    this.dialogQueue = lines.slice();
    this.dialogActive = true;
    this.promptEl.classList.remove('on');
    this.dialogEl.classList.add('on');
    return new Promise((res) => {
      this.dialogResolve = res;
      this.nextLine();
    });
  }
  private nextLine() {
    const line = this.dialogQueue.shift();
    if (!line) {
      this.dialogEl.classList.remove('on', 'wait');
      this.dialogActive = false;
      this.typing = null;
      const r = this.dialogResolve;
      this.dialogResolve = null;
      r?.();
      return;
    }
    const who = this.dialogEl.querySelector('.who') as HTMLElement;
    who.textContent = line.who ?? '';
    who.style.display = line.who ? '' : 'none';
    (this.dialogEl.querySelector('.text') as HTMLElement).textContent = '';
    this.dialogEl.classList.remove('wait');
    this.typing = { full: line.text, shown: 0, t: 0, resolve: () => {}, done: false };
  }

  setPaused(p: boolean) {
    if (this.paused === p) return;
    this.paused = p;
    this.pauseEl.classList.toggle('on', p);
    this.onPause?.(p);
  }
  markSetting(k: 'q' | 'v' | 'd' | 'g', v: string) {
    this.pauseEl.querySelectorAll<HTMLElement>(`[data-k="${k}"] .opt`).forEach((o) => o.classList.toggle('sel', o.dataset.v === v));
  }

  update(dt: number) {
    if (this.areaTimer > 0) {
      this.areaTimer -= dt;
      if (this.areaTimer <= 0) this.areaEl.classList.remove('on');
    }
    this.menu.update(dt);
    const ty = this.typing;
    if (ty && this.dialogActive) {
      const advance = this.input.pressed('interact') || this.input.pressed('attack');
      if (advance) { this.input.consume('interact'); this.input.consume('attack'); }
      if (!ty.done) {
        ty.t += dt * (advance ? 400 : 34);
        const n = Math.min(ty.full.length, Math.floor(ty.t));
        if (n !== ty.shown) {
          const ch = ty.full[n - 1];
          if (n % 2 === 0 && ch && !/[\s，。！？、…—,.!?]/.test(ch)) this.onBlip?.();
          ty.shown = n;
          (this.dialogEl.querySelector('.text') as HTMLElement).textContent = ty.full.slice(0, n);
        }
        if (n >= ty.full.length) { ty.done = true; this.dialogEl.classList.add('wait'); }
      } else if (advance) this.nextLine();
    }
  }
}
