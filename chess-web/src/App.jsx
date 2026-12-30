import { forwardRef, useEffect, useRef, useState } from "react";
import { Chess } from "chess.js";
import { Chessboard } from "react-chessboard";
import Basics from "./Basics";
import { answerLocally } from "./knowledge";

const API_KEY = import.meta.env.VITE_API_KEY || "";
const API_URL = (import.meta.env.VITE_API_URL || "http://127.0.0.1:8000").replace(/\/$/, "");
const PROGRESS_KEY = "chessCoachDone";
const SESSIONS_KEY = "chessCoachSessions";
const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const FILES = "abcdefgh";

// How important a note must be before the coach speaks, per mode
const MODE_MIN = { guided: 25, coached: 80, independent: 999 };

// ---------------- voice ----------------
// Every spoken message goes through speakSeq. A token makes stale callbacks harmless:
// when a new message starts or the student presses Stop, the old one can no longer fire.
let speechToken = 0;

// Slower and smoother by default. The sliders in the page change these live.
const voiceSettings = { rate: 0.9, pitch: 1, voiceName: "" };

// Use the chosen voice, otherwise prefer the natural-sounding ones most systems include.
function pickVoice() {
  const voices = window.speechSynthesis?.getVoices() || [];
  if (voiceSettings.voiceName) {
    const chosen = voices.find((v) => v.name === voiceSettings.voiceName);
    if (chosen) return chosen;
  }
  const rank = (v) =>
    /premium|enhanced|natural|neural/i.test(v.name) ? 0
    : /samantha|ava|allison|karen|moira|daniel|google us english|google uk english/i.test(v.name) ? 1
    : 2;
  return voices.filter((v) => v.lang.startsWith("en")).sort((a, b) => rank(a) - rank(b))[0] || null;
}

function loadPref(key, fallback) {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}

function savePref(key, value) {
  try {
    localStorage.setItem(key, String(value));
  } catch {
    /* storage may be unavailable */
  }
}

function stopSpeaking() {
  speechToken += 1;
  window.speechSynthesis?.cancel();
}

function speakSeq(text, onEnd) {
  const synth = window.speechSynthesis;
  const token = ++speechToken;
  const finish = () => {
    if (token === speechToken && onEnd) onEnd();
  };
  if (!synth) {
    setTimeout(finish, 1500);
    return;
  }
  synth.cancel();
  const parts = text.split(/(?<=[.!?])\s+/).filter(Boolean);
  // Chrome can drop speech that starts right after cancel(), so wait a moment.
  setTimeout(() => {
    if (token !== speechToken) return;
    parts.forEach((p, i) => {
      const u = new SpeechSynthesisUtterance(p);
      u.rate = voiceSettings.rate;
      u.pitch = voiceSettings.pitch;
      const v = pickVoice();
      if (v) u.voice = v;
      if (i === parts.length - 1) {
        u.onend = finish;
        u.onerror = finish;
      }
      synth.speak(u);
    });
  }, 60);
}

function speak(text, on) {
  if (on) speakSeq(text);
}

// First n sentences. The full text stays on screen; only this part is spoken.
function brief(text, n = 2) {
  return text.split(/(?<=[.!?])\s+/).slice(0, n).join(" ");
}

// ---------------- helpers ----------------
async function postJSON(path, body) {
  const r = await fetch(`${API_URL}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(API_KEY && { "X-API-Key": API_KEY }) },
    body: JSON.stringify(body),
  });
  return { ok: r.ok, data: await r.json() };
}

function loadList(key) {
  try {
    return JSON.parse(localStorage.getItem(key) || "[]");
  } catch {
    return [];
  }
}

function saveList(key, list) {
  try {
    localStorage.setItem(key, JSON.stringify(list));
  } catch {
    /* storage may be unavailable */
  }
}

// Tokens: "e4", "file:e", "rank:4", "moves:d4" (every square the piece on d4 can reach)
function expandSquares(tokens = [], fen) {
  const out = new Set();
  tokens.forEach((t) => {
    if (t.startsWith("file:")) for (let r = 1; r <= 8; r++) out.add(t.slice(5) + r);
    else if (t.startsWith("rank:")) for (const f of FILES) out.add(f + t.slice(5));
    else if (t.startsWith("moves:")) {
      try {
        new Chess(fen).moves({ square: t.slice(6), verbose: true }).forEach((m) => out.add(m.to));
      } catch {
        /* ignore bad squares */
      }
    } else out.add(t);
  });
  return [...out];
}

// Decide which part of the coach should answer a question
function routeQuestion(q) {
  const t = q.toLowerCase();
  if (/(what can i play|options|best move|good move|candidate|what should i do|next move|my move)/.test(t)) return "options";
  if (/(threat|attacking me|what is black doing|what is white doing|in danger|hanging)/.test(t)) return "threats";
  if (/(what if|should i play|how about|what about|if i play)/.test(t)) return "whatif";
  return "knowledge";
}

// Does this move (already played on `after`) satisfy the lesson goal?
function meetsGoal(L, m, uci, after) {
  switch (L.goal) {
    case "move":
      return L.targets.includes(uci);
    case "from":
      return m.from === L.from;
    case "mate":
      return after.isCheckmate();
    case "check":
      return after.isCheck();
    case "castle":
      return m.flags.includes("k") || m.flags.includes("q");
    case "promote":
      return Boolean(m.promotion);
    case "any":
      return true;
    default:
      return false;
  }
}

const NO_DEMO = { squares: [], arrows: [] };

const SquareWithName = forwardRef(function SquareWithName({ children, square, style }, ref) {
  return (
    <div ref={ref} style={{ ...style, position: "relative" }}>
      {children}
      <span className="sq-name">{square}</span>
    </div>
  );
});

function PlayerBar({ avatar, name, sub, active, note }) {
  return (
    <div className="playerbar">
      <div className="avatar">{avatar}</div>
      <div>
        <div className="name">{name}</div>
        {sub && <div className="sub">{sub}</div>}
      </div>
      <div className="spacer" />
      {note && <span className="note">{note}</span>}
      <span className={"dot" + (active ? " on" : "")} />
    </div>
  );
}

export default function App() {
  const [game, setGame] = useState(new Chess());
  const [review, setReview] = useState(null);
  const [status, setStatus] = useState("Your move (White).");
  const [level, setLevel] = useState(3);
  const [busy, setBusy] = useState(false);
  const [voiceOn, setVoiceOn] = useState(true);
  const [voices, setVoices] = useState([]);
  const [voiceName, setVoiceName] = useState(loadPref("chessVoiceName", ""));
  const [rate, setRate] = useState(Number(loadPref("chessVoiceRate", "0.9")));
  const [coachText, setCoachText] = useState("");
  const [listening, setListening] = useState(false);
  const [heard, setHeard] = useState("");
  const [typed, setTyped] = useState("");
  const [showBasics, setShowBasics] = useState(false);
  const [lastYou, setLastYou] = useState(null);
  const [lastEngine, setLastEngine] = useState(null);
  const [hintArrow, setHintArrow] = useState(null);
  const [sanList, setSanList] = useState([]); // move list shown in the side panel
  const [tab, setTab] = useState("play");
  const [boardW, setBoardW] = useState(560);
  const [showNames, setShowNames] = useState(loadPref("chessShowNames", "1") === "1");

  // proactive coaching
  const [coachMode, setCoachMode] = useState("guided");
  const [pending, setPending] = useState(null);
  const turnNo = useRef(0);
  const spokenAt = useRef({});
  const lastAuto = useRef(-10);
  const fails = useRef(0);

  // lessons
  const [lessons, setLessons] = useState([]);
  const [lessonError, setLessonError] = useState("");
  const [lesson, setLesson] = useState(null);
  const [lessonDone, setLessonDone] = useState(false);
  const [showLessons, setShowLessons] = useState(false);
  const [done, setDone] = useState(loadList(PROGRESS_KEY));

  // training sessions
  const [course, setCourse] = useState([]);
  const [showSessions, setShowSessions] = useState(false);
  const [sessionIdx, setSessionIdx] = useState(null);
  const [stepIdx, setStepIdx] = useState(0);
  const [stepDone, setStepDone] = useState(false);
  const [quiz, setQuiz] = useState(null);
  const [demo, setDemo] = useState(NO_DEMO);
  const [auto, setAuto] = useState(true);
  const [doneSessions, setDoneSessions] = useState(loadList(SESSIONS_KEY));
  const sess = useRef({ si: null, ti: 0 });
  const playCount = useRef(0);
  const autoRef = useRef(true);
  const runStepRef = useRef(null);
  autoRef.current = auto;
  voiceSettings.rate = rate;
  voiceSettings.voiceName = voiceName;

  // Voices load asynchronously in most browsers
  useEffect(() => {
    const synth = window.speechSynthesis;
    if (!synth) return;
    const load = () => setVoices(synth.getVoices().filter((v) => v.lang.startsWith("en")));
    load();
    synth.addEventListener("voiceschanged", load);
    return () => synth.removeEventListener("voiceschanged", load);
  }, []);

  // Keep the board sized to the window
  useEffect(() => {
    const fit = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      setBoardW(w < 980 ? Math.max(280, Math.min(w - 24, 600)) : Math.max(360, Math.min(640, h - 190)));
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);

  useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}lessons.json`)
      .then((r) => r.json())
      .then(setLessons)
      .catch(() => setLessonError("Could not load lessons.json. Is it in the public folder?"));
    fetch(`${import.meta.env.BASE_URL}course.json`)
      .then((r) => r.json())
      .then(setCourse)
      .catch(() => setLessonError("Could not load course.json. Is it in the public folder?"));
  }, []);

  function say(text, sentences = 2) {
    setCoachText(text);
    speak(brief(text, sentences), voiceOn);
  }

  function markDone(id) {
    setDone((prev) => {
      if (prev.includes(id)) return prev;
      const next = [...prev, id];
      saveList(PROGRESS_KEY, next);
      return next;
    });
  }

  async function askCoach(body) {
    try {
      const { ok, data } = await postJSON("/coach", body);
      say(ok ? data.text : "The coach could not answer that.");
    } catch {
      setCoachText("Coach is offline.");
    }
  }

  async function explainMove(item) {
    if (!item) {
      say("Make a move first, then I can explain it.");
      return;
    }
    try {
      const { ok, data } = await postJSON("/explain-move", item);
      say(ok ? data.text : data.detail || "Could not explain that move.");
    } catch {
      setCoachText("Coach is offline.");
    }
  }

  async function getHint() {
    if (lesson !== null) {
      say(lessons[lesson].hint || "Take your time and look at every piece.");
      return;
    }
    try {
      const { ok, data } = await postJSON("/hint", { fen: game.fen() });
      if (ok) {
        setHintArrow(data);
        say(data.text);
      } else {
        say(data.detail || "No hint available.");
      }
    } catch {
      setCoachText("Coach is offline.");
    }
  }

  // Student asks something by voice or typing
  async function handleQuestion(q) {
    setHeard(q);
    const route = routeQuestion(q);
    try {
      if (route === "options") {
        const { ok, data } = await postJSON("/options", { fen: game.fen() });
        if (ok) {
          say(data.text);
          const u = data.options[0].uci;
          setHintArrow({ from: u.slice(0, 2), to: u.slice(2, 4) });
        } else {
          say(data.detail || "No options right now.");
        }
        return;
      }
      if (route === "threats") {
        const { data } = await postJSON("/threats", { fen: game.fen() });
        say(data.text);
        return;
      }
      if (route === "whatif") {
        const { data } = await postJSON("/whatif", { fen: game.fen(), text: q });
        say(data.text);
        return;
      }
    } catch {
      setCoachText("Coach is offline.");
      return;
    }
    const local = answerLocally(q);
    if (local) say(local);
    else askCoach({ fen: game.fen(), question: q });
  }

  function listen() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      setStatus("Voice input needs Chrome or Safari.");
      return;
    }
    const rec = new SR();
    rec.lang = "en-US";
    rec.onresult = (e) => handleQuestion(e.results[0][0].transcript);
    rec.onerror = (e) => {
      setListening(false);
      setStatus(
        e.error === "not-allowed"
          ? "Microphone is blocked. Allow it in the browser address bar."
          : e.error === "no-speech"
          ? "I did not hear anything. Try again."
          : "Voice error: " + e.error
      );
    };
    rec.onend = () => setListening(false);
    setListening(true);
    setStatus("Listening...");
    rec.start();
  }

  // ---------- proactive coaching: at most ONE note per turn ----------
  function coachAbout(notes) {
    const min = MODE_MIN[coachMode];
    const n = notes.find((x) => {
      if (x.priority < min) return false;
      if (x.priority >= 80) return true;
      if (turnNo.current - lastAuto.current < 3) return false;
      const last = spokenAt.current[x.kind];
      return last === undefined || turnNo.current - last >= 6;
    });
    if (!n) return false;
    spokenAt.current[n.kind] = turnNo.current;
    lastAuto.current = turnNo.current;
    setPending(n.arrow ? n : null);
    say(n.text, 1);
    return true;
  }

  async function coachTurn(d, fenBefore) {
    if (coachMode === "independent") return;
    turnNo.current += 1;
    let pre = [];
    if (!d.game_over) {
      try {
        const r = await postJSON("/premove", { fen: d.fen });
        if (r.ok) pre = r.data.notes;
      } catch {
        /* coach stays quiet if the call fails */
      }
    }
    const all = [...(d.notes || []), ...pre].sort((a, b) => b.priority - a.priority);
    const spoke = coachAbout(all);
    if (!spoke && ["Mistake", "Blunder"].includes(d.review.label)) askCoach({ fen: fenBefore, review: d.review });
  }

  // ---------- lessons ----------
  function resetMarkers() {
    setSanList([]);
    setReview(null);
    setLastYou(null);
    setLastEngine(null);
    setHintArrow(null);
    setPending(null);
  }

  function leaveSession() {
    sess.current.si = null;
    setSessionIdx(null);
    setQuiz(null);
    setDemo(NO_DEMO);
  }

  function startLesson(i, inSession = false) {
    const L = lessons[i];
    if (!inSession) leaveSession();
    setLesson(i);
    setLessonDone(false);
    setGame(new Chess(L.fen));
    resetMarkers();
    setShowLessons(false);
    setStatus(L.title);
    fails.current = 0;
    say(L.intro, 4);
    if (L.goal === "info") {
      setLessonDone(true);
      markDone(L.id);
      if (inSession) setStepDone(true);
    }
  }

  function nextLesson() {
    if (lesson !== null && lesson + 1 < lessons.length) startLesson(lesson + 1);
    else say("That was the last lesson. Well done! Try a full game against Stockfish.");
  }

  function newGame() {
    leaveSession();
    stopSpeaking();
    setLesson(null);
    setLessonDone(false);
    setGame(new Chess());
    resetMarkers();
    setCoachText("");
    setStatus("Your move (White).");
  }

  // ---------- training sessions ----------
  function startSession(i) {
    setShowSessions(false);
    setShowLessons(false);
    setShowBasics(false);
    runStep(i, 0);
  }

  function finishSession(si) {
    const id = course[si].id;
    setDoneSessions((prev) => {
      if (prev.includes(id)) return prev;
      const next = [...prev, id];
      saveList(SESSIONS_KEY, next);
      return next;
    });
    const hasNext = si + 1 < course.length;
    leaveSession();
    setLesson(null);
    setGame(new Chess());
    resetMarkers();
    setStatus("Session complete");
    const msg = hasNext
      ? `Session complete. Great work! Open Training sessions to start ${course[si + 1].title}.`
      : "You finished the whole course. Congratulations!";
    setCoachText(msg);
    speakSeq(msg);
  }

  function runStep(si, ti) {
    const steps = course[si].steps;
    if (ti >= steps.length) {
      finishSession(si);
      return;
    }
    const step = steps[ti];
    sess.current = { si, ti };
    setSessionIdx(si);
    setStepIdx(ti);
    setStepDone(false);
    setQuiz(null);
    setDemo(NO_DEMO);
    resetMarkers();
    setLessonDone(false);
    stopSpeaking();

    if (step.type === "say") {
      const fen = step.fen || START_FEN;
      setLesson(null);
      setGame(new Chess(fen));
      setDemo({ squares: expandSquares(step.highlight, fen), arrows: step.arrows || [] });
      setStatus(course[si].title);
      setCoachText(step.text);
      if (!voiceOn) {
        setStepDone(true);
        return;
      }
      speakSeq(step.text, () => {
        if (sess.current.si !== si || sess.current.ti !== ti) return;
        setStepDone(true);
        if (autoRef.current)
          setTimeout(() => {
            if (sess.current.si === si && sess.current.ti === ti) runStepRef.current(si, ti + 1);
          }, 900);
      });
    } else if (step.type === "do") {
      const li = lessons.findIndex((l) => l.id === step.lesson);
      if (li < 0) {
        setStepDone(true);
        setCoachText("That exercise is missing from lessons.json.");
        return;
      }
      startLesson(li, true);
    } else if (step.type === "quiz") {
      setLesson(null);
      setGame(new Chess(step.fen || START_FEN));
      setQuiz({ ...step, tries: 0, picked: null });
      setStatus(course[si].title);
      setCoachText(step.q);
      speak(step.q + " Choose an answer.", voiceOn);
    } else if (step.type === "play") {
      setLesson(null);
      setGame(new Chess(step.fen || START_FEN));
      setLevel(step.level || 2);
      playCount.current = 0;
      setStatus("Your move (White).");
      setCoachText(step.text);
      speak(step.text, voiceOn);
    }
  }
  runStepRef.current = runStep;

  const nextStep = () => runStep(sess.current.si, sess.current.ti + 1);
  const prevStep = () => runStep(sess.current.si, Math.max(0, sess.current.ti - 1));
  const repeatStep = () => runStep(sess.current.si, sess.current.ti);

  function exitSession() {
    newGame();
  }

  function answerQuiz(i) {
    if (!quiz || stepDone) return;
    if (i === quiz.answer) {
      setQuiz({ ...quiz, picked: i });
      setStepDone(true);
      say("Correct! " + (quiz.explain || ""), 2);
    } else {
      const tries = quiz.tries + 1;
      if (tries >= 2) {
        setQuiz({ ...quiz, tries, picked: quiz.answer });
        setStepDone(true);
        say(`The answer is ${quiz.options[quiz.answer]}. ${quiz.explain || ""}`, 3);
      } else {
        setQuiz({ ...quiz, tries });
        say("Not quite. Try again.", 1);
      }
    }
  }

  // ---------- moves ----------
  async function onDrop(from, to) {
    if (busy) return false;

    const curStep = sess.current.si !== null ? course[sess.current.si].steps[sess.current.ti] : null;
    if (curStep && (curStep.type === "say" || curStep.type === "quiz")) return false;

    const copy = new Chess(game.fen());
    let m;
    try {
      m = copy.move({ from, to, promotion: "q" });
    } catch {
      return false;
    }
    if (!m) return false;

    const uci = from + to + (m.promotion || "");
    const fenBefore = game.fen();
    setHintArrow(null);
    setPending(null);

    // ----- Lesson mode -----
    if (lesson !== null) {
      const L = lessons[lesson];
      if (L.goal === "info" || lessonDone) return false;
      setLastYou({ fen: fenBefore, move: uci });
      if (meetsGoal(L, m, uci, copy)) {
        setGame(copy);
        setLessonDone(true);
        markDone(L.id);
        fails.current = 0;
        if (sess.current.si !== null) setStepDone(true);
        say(L.success || "Exactly right. Well done!", 2);
        return true;
      }
      fails.current += 1;
      say(fails.current === 1 ? "Not quite. Try again." : "Not quite. " + (L.hint || "Try again."), 2);
      return false;
    }

    // ----- Normal game -----
    if (game.isGameOver()) return false;
    setLastYou({ fen: fenBefore, move: uci });
    setGame(copy);
    setBusy(true);
    setStatus("Stockfish is thinking...");
    try {
      const { ok, data: d } = await postJSON("/play", { fen: fenBefore, move: uci, level });
      if (!ok) {
        setGame(new Chess(fenBefore));
        setStatus(d.detail || "Error");
      } else {
        setGame(new Chess(d.fen));
        setReview(d.review);
        setSanList((prev) => [...prev, m.san, ...(d.engine_move ? [d.engine_move.san] : [])]);
        if (d.engine_move) setLastEngine({ fen: copy.fen(), move: d.engine_move.uci });
        setStatus(d.game_over ? `Game over: ${d.result}` : "Your move.");
        coachTurn(d, fenBefore);
        if (curStep && curStep.type === "play") {
          playCount.current += 1;
          if (playCount.current >= curStep.moves || d.game_over) {
            setStepDone(true);
            setStatus(`Practice finished (${playCount.current} moves). Press Continue when you are ready.`);
          }
        }
      }
    } catch {
      setGame(new Chess(fenBefore));
      setStatus("API not reachable.");
    }
    setBusy(false);
    return true;
  }

  // ---------- render ----------
  const stages = [];
  lessons.forEach((L, i) => {
    let st = stages.find((x) => x.name === L.stage);
    if (!st) {
      st = { name: L.stage, items: [] };
      stages.push(st);
    }
    st.items.push({ L, i });
  });

  const squareStyles = {};
  demo.squares.forEach((sq) => {
    squareStyles[sq] = { background: "rgba(255, 204, 0, 0.55)" };
  });
  const arrows = [...demo.arrows, ...(hintArrow ? [[hintArrow.from, hintArrow.to]] : [])];

  const current = lesson !== null ? lessons[lesson] : null;
  const session = sessionIdx !== null ? course[sessionIdx] : null;
  const teaching = current !== null || session !== null;
  const totalMinutes = course.reduce((a, c) => a + c.minutes, 0);

  const pairs = [];
  for (let i = 0; i < sanList.length; i += 2) pairs.push([sanList[i], sanList[i + 1]]);

  return (
    <div className="app">
      <header className="header">
        <span className="brand">{"\u265E"} Chess Coach</span>
        <span className="spacer" />
        <label className="toggle">
          <input
            type="checkbox"
            checked={showNames}
            onChange={(e) => {
              setShowNames(e.target.checked);
              savePref("chessShowNames", e.target.checked ? "1" : "0");
            }}
          />{" "}
          Square names
        </label>
        <label className="toggle">
          <input type="checkbox" checked={voiceOn} onChange={(e) => setVoiceOn(e.target.checked)} /> Coach voice
        </label>
        <button onClick={stopSpeaking}>Stop talking</button>
      </header>

      <div className="layout">
        {/* ---------------- board column ---------------- */}
        <section className="board-col" style={{ width: boardW + 26 }}>
          <PlayerBar
            avatar={teaching ? "\uD83C\uDF93" : "\uD83E\uDD16"}
            name={teaching ? "Coach" : "Stockfish"}
            sub={teaching ? (current ? current.title : session.title) : `Level ${level}`}
            active={!teaching && game.turn() === "b"}
            note={busy ? "thinking..." : ""}
          />
          <div className={"board-wrap" + (showNames ? " show-names" : "")}>
            <div className="ranks" style={{ height: boardW }}>
              {[8, 7, 6, 5, 4, 3, 2, 1].map((r) => (
                <div key={r} style={{ height: boardW / 8 }}>{r}</div>
              ))}
            </div>
            <Chessboard
              position={game.fen()}
              onPieceDrop={onDrop}
              boardWidth={boardW}
              customArrows={arrows}
              customSquareStyles={squareStyles}
              customDarkSquareStyle={{ backgroundColor: "#779556" }}
              customLightSquareStyle={{ backgroundColor: "#ebecd0" }}
              showBoardNotation={false}
              customSquare={SquareWithName}
            />
          </div>
          <div className="files">
            {"abcdefgh".split("").map((f) => (
              <div key={f} style={{ width: boardW / 8 }}>{f}</div>
            ))}
          </div>
          <PlayerBar avatar={"\uD83D\uDE42"} name="You" sub="White" active={game.turn() === "w"} />
          <div className="status">{status}</div>
        </section>

        {/* ---------------- side panel ---------------- */}
        <aside className="panel">
          <div className="tabs">
            {[["play", "Play"], ["learn", "Learn"], ["coach", "Coach"]].map(([id, label]) => (
              <button key={id} className={"tab" + (tab === id ? " active" : "")} onClick={() => setTab(id)}>
                {label}
              </button>
            ))}
          </div>

          <div className="panel-body">
            {/* training session progress */}
            {session && (
              <div className="card session">
                <b>{session.title}</b>
                <div className="sub">Step {stepIdx + 1} of {session.steps.length}</div>
                <div className="bar">
                  <div
                    className="fill"
                    style={{ width: `${((stepIdx + (stepDone ? 1 : 0)) / session.steps.length) * 100}%` }}
                  />
                </div>
                <div className="row">
                  <button onClick={prevStep} disabled={stepIdx === 0}>Back</button>
                  <button onClick={repeatStep}>Repeat</button>
                  <button className="primary" onClick={nextStep}>{stepDone ? "Continue" : "Skip"}</button>
                  <button onClick={exitSession}>Exit</button>
                </div>
                <label className="toggle small">
                  <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> Auto-continue after narration
                </label>
              </div>
            )}

            {/* quiz */}
            {quiz && (
              <div className="card">
                <b>{quiz.q}</b>
                <div className="options">
                  {quiz.options.map((o, i) => (
                    <button
                      key={i}
                      className={"opt" + (stepDone && i === quiz.answer ? " ok" : "")}
                      onClick={() => answerQuiz(i)}
                      disabled={stepDone}
                    >
                      {o}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* single lesson controls */}
            {current && !session && (
              <div className="card">
                <b>Lesson: {current.title}</b>
                <div className="row">
                  <button onClick={getHint}>Hint</button>
                  {current.goal !== "info" && <button onClick={() => startLesson(lesson)}>Restart</button>}
                  {lessonDone && lesson + 1 < lessons.length && (
                    <button className="primary" onClick={nextLesson}>Next lesson</button>
                  )}
                  <button onClick={newGame}>Back to playing</button>
                </div>
              </div>
            )}

            {/* coach bubble */}
            {coachText && (
              <div className="card coach">
                <div className="coach-head">{"\uD83C\uDF93"} Coach</div>
                <div>{coachText}</div>
                <div className="row">
                  {pending && (
                    <button
                      className="primary"
                      onClick={() => {
                        setHintArrow({ from: pending.arrow[0], to: pending.arrow[1] });
                        setPending(null);
                      }}
                    >
                      Show me
                    </button>
                  )}
                  <button onClick={() => speakSeq(coachText)}>Read it all</button>
                </div>
              </div>
            )}
            {heard && <div className="sub">You asked: "{heard}"</div>}
            {lessonError && <div className="error">{lessonError}</div>}

            {/* ---------- PLAY tab ---------- */}
            {tab === "play" && (
              <>
                <button className="primary wide" onClick={newGame}>New game vs Stockfish</button>

                <div className="card">
                  <label className="field">
                    Opponent strength: Level {level}
                    <input type="range" min="0" max="20" value={level} onChange={(e) => setLevel(+e.target.value)} />
                  </label>
                  <label className="field">
                    Coach style
                    <select value={coachMode} onChange={(e) => setCoachMode(e.target.value)}>
                      <option value="guided">Guided: speaks often</option>
                      <option value="coached">Coached: important moments</option>
                      <option value="independent">Independent: silent</option>
                    </select>
                  </label>
                </div>

                <div className="row">
                  <button onClick={getHint}>Hint</button>
                  <button onClick={() => explainMove(lastYou)}>Explain my move</button>
                  <button onClick={() => explainMove(lastEngine)}>Explain Stockfish</button>
                </div>

                <div className="card">
                  <b>Moves</b>
                  {pairs.length === 0 ? (
                    <div className="sub">No moves yet. Drag a piece to start.</div>
                  ) : (
                    <div className="moves">
                      {pairs.map((p, i) => (
                        <div className="move-row" key={i}>
                          <span className="num">{i + 1}.</span>
                          <span>{p[0]}</span>
                          <span>{p[1] || ""}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {review && lesson === null && !session && (
                  <div className={"card review " + review.label.toLowerCase()}>
                    <b>{review.san}</b>: {review.label}
                    <div className="sub">about {review.loss} centipawns lost</div>
                  </div>
                )}
              </>
            )}

            {/* ---------- LEARN tab ---------- */}
            {tab === "learn" && (
              <>
                <div className="card">
                  <b>Starter course: about {Math.round((totalMinutes / 60) * 10) / 10} hours</b>
                  <div className="sub">
                    {doneSessions.length} of {course.length} sessions done. Times are estimates.
                  </div>
                  {course.map((c, i) => (
                    <div className="session-row" key={c.id}>
                      <div>
                        <div className="name">
                          {doneSessions.includes(c.id) ? "\u2713 " : ""}
                          {c.title}
                        </div>
                        <div className="sub">about {c.minutes} min. {c.about}</div>
                      </div>
                      <button className="primary" onClick={() => { startSession(i); setTab("coach"); }}>
                        {doneSessions.includes(c.id) ? "Repeat" : "Start"}
                      </button>
                    </div>
                  ))}
                </div>

                <div className="card">
                  <b>Practice lessons ({done.length}/{lessons.length})</b>
                  {stages.map((st) => (
                    <div key={st.name} className="stage">
                      <div className="sub">{st.name}</div>
                      <div className="chips">
                        {st.items.map(({ L, i }) => (
                          <button
                            key={L.id}
                            className={"chip" + (done.includes(L.id) ? " done" : "") + (lesson === i ? " active" : "")}
                            onClick={() => startLesson(i)}
                          >
                            {done.includes(L.id) ? "\u2713 " : ""}
                            {L.title}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>

                <button className="wide" onClick={() => setShowBasics(!showBasics)}>
                  {showBasics ? "Hide board reference" : "Board reference (read aloud)"}
                </button>
                {showBasics && (
                  <Basics
                    onClose={() => {
                      stopSpeaking();
                      setShowBasics(false);
                    }}
                    onSpeak={(t) => voiceOn && speakSeq(t)}
                    onStop={stopSpeaking}
                  />
                )}
              </>
            )}

            {/* ---------- COACH tab ---------- */}
            {tab === "coach" && (
              <>
                <div className="card">
                  <b>Ask the coach</b>
                  <div className="row">
                    <button onClick={() => handleQuestion("what are my options")}>What are my options?</button>
                    <button onClick={() => handleQuestion("what is the threat")}>What is the threat?</button>
                  </div>
                  <div className="row">
                    <button className="primary" onClick={listen} disabled={listening}>
                      {listening ? "Listening..." : "\uD83C\uDFA4 Ask by voice"}
                    </button>
                  </div>
                  <form
                    className="row"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (typed.trim()) {
                        handleQuestion(typed.trim());
                        setTyped("");
                      }
                    }}
                  >
                    <input
                      className="grow"
                      placeholder="e.g. what if I play knight f3"
                      value={typed}
                      onChange={(e) => setTyped(e.target.value)}
                    />
                    <button type="submit">Ask</button>
                  </form>
                </div>

                <div className="card">
                  <b>Voice</b>
                  <label className="field">
                    Speed {rate.toFixed(2)}
                    <input
                      type="range"
                      min="0.6"
                      max="1.2"
                      step="0.05"
                      value={rate}
                      onChange={(e) => {
                        setRate(+e.target.value);
                        savePref("chessVoiceRate", e.target.value);
                      }}
                    />
                  </label>
                  <label className="field">
                    Voice
                    <select
                      value={voiceName}
                      onChange={(e) => {
                        setVoiceName(e.target.value);
                        savePref("chessVoiceName", e.target.value);
                      }}
                    >
                      <option value="">Automatic (best available)</option>
                      {voices.map((v) => (
                        <option key={v.name} value={v.name}>{v.name}</option>
                      ))}
                    </select>
                  </label>
                  <div className="row">
                    <button onClick={() => speakSeq("Hello. I am your chess coach. Let's learn something new today.")}>
                      Test voice
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
