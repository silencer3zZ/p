const dict = {
  zh: {
    langTip: "Switch to English",
    panelTip: "显示/隐藏控制面板",
    hideTip: "隐藏界面 (H)",
    fullTip: "全屏 (F)",
    sceneTitle: "场景",
    tree: "聚成圣诞树",
    galaxy: "散成星河",
    themeClassic: "经典金绿",
    themeFrost: "冰雪蓝",
    themeBlossom: "樱花粉",
    photosTitle: "回忆照片",
    photoCount: "{n} 张",
    randomPhoto: "抽一张回忆",
    putBack: "放回去",
    musicTitle: "音乐",
    builtinTrack: "Jingle Bells（八音盒）",
    play: "播放",
    pause: "暂停",
    gestureTitle: "手势控制",
    camOn: "打开摄像头",
    camOff: "关闭摄像头",
    camLoading: "正在加载手势模型…",
    camReady: "已就绪，把手举到摄像头前",
    camHands: "检测到 {n} 只手 · {g}",
    camNone: "没看到手",
    camError: "摄像头打不开：{e}",
    gFist: "握拳：聚成圣诞树",
    gOpen: "张开手：散成星河",
    gMove: "移动手掌：旋转视角",
    gPinch: "捏合：抓一张照片放大，松开放回",
    gestureFist: "握拳",
    gestureOpen: "张开",
    gestureBack: "手背",
    gestureV: "V 字手势",
    gesturePinch: "捏合",
    gestureNone: "放松",
    recordTitle: "导出视频",
    recStart: "开始录制",
    recStop: "停止并下载 {t}",
    recNote: "会录下 3D 画面、标题和音乐，最长 60 秒。",
    recHandLabel: "开着摄像头时，视频角落显示：",
    recHandSkeleton: "手势骨架",
    recHandVideo: "摄像头画面",
    recHandNone: "不显示",
    recSaved: "视频已下载",
    recUnsupported: "这个浏览器不支持录制，试试电脑版 Chrome",
    hint: "拖拽旋转 · 滚轮缩放 · 点照片放大 · 双击或按空格切换树和星河 · 标题可以直接点击修改",
    loading: "正在点亮星光",
    subtitle: "愿星光照亮每一段回忆。",
    cleared: "已清空，恢复十张默认回忆",
    noWebgl: "你的浏览器不支持 WebGL，没法显示 3D 画面。",
  },
  en: {
    langTip: "切换到中文",
    panelTip: "Show / hide panel",
    hideTip: "Hide UI (H)",
    fullTip: "Fullscreen (F)",
    sceneTitle: "Scene",
    tree: "Gather into tree",
    galaxy: "Scatter to galaxy",
    themeClassic: "Classic",
    themeFrost: "Frost",
    themeBlossom: "Blossom",
    photosTitle: "Memories",
    photoCount: "{n} photos",
    randomPhoto: "Pick a memory",
    putBack: "Put it back",
    musicTitle: "Music",
    builtinTrack: "Jingle Bells (music box)",
    play: "Play",
    pause: "Pause",
    gestureTitle: "Hand gestures",
    camOn: "Turn on camera",
    camOff: "Turn off camera",
    camLoading: "Loading hand model…",
    camReady: "Ready. Raise a hand to the camera",
    camHands: "{n} hand(s) · {g}",
    camNone: "No hands in view",
    camError: "Camera unavailable: {e}",
    gFist: "Fist: gather into the tree",
    gOpen: "Open hand: scatter into a galaxy",
    gMove: "Move your palm: orbit the view",
    gPinch: "Pinch: grab a photo, release to put it back",
    gestureFist: "fist",
    gestureOpen: "open",
    gestureBack: "back of hand",
    gestureV: "V sign",
    gesturePinch: "pinch",
    gestureNone: "relaxed",
    recordTitle: "Export video",
    recStart: "Start recording",
    recStop: "Stop & download {t}",
    recNote: "Records the 3D scene, title and music, up to 60 seconds.",
    recHandLabel: "With the camera on, show in the video corner:",
    recHandSkeleton: "Hand skeleton",
    recHandVideo: "Camera view",
    recHandNone: "Nothing",
    recSaved: "Video downloaded",
    recUnsupported: "Recording isn't supported here. Try desktop Chrome.",
    hint: "Drag to orbit · scroll to zoom · click a photo · double-click or Space to switch tree / galaxy · click the title to edit it",
    loading: "Lighting the stars",
    subtitle: "A Little Magic, A Lot of Memories.",
    cleared: "Cleared; restored the ten default memories",
    noWebgl: "Your browser doesn't support WebGL, so the 3D scene can't be shown.",
  },
};

let saved;
try{saved=localStorage.getItem("sm-lang")}catch{}
let lang = saved==="en"?"en":"zh";

export function t(key, vars = {}) {
  let s = dict[lang][key] ?? dict.en[key] ?? key;
  for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, v);
  return s;
}

export const getLang = () => lang;

export function setLang(next) {
  lang = next;
  try{localStorage.setItem("sm-lang", next)}catch{}
  applyI18n();
}

export function applyI18n() {
  document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
  document.querySelectorAll("[data-i18n]").forEach((el) => (el.textContent = t(el.dataset.i18n)));
  document.querySelectorAll("[data-i18n-title]").forEach((el) => {
    el.title = t(el.dataset.i18nTitle);
    el.setAttribute("aria-label", el.title);
  });
}
