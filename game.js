(function () {
  "use strict";

  var SIZE = Renju.SIZE, BLACK = Renju.BLACK, WHITE = Renju.WHITE;
  var TERR_KOMI = 1.5;
  var APP_REFRESH_KEY = "dongne_games_app_refresh";
  // Keep unfinished modes hidden until they are ready.
  var ENABLE_ALK_TERRITORY = false;
  var ENABLE_RELAY = false;
  var ENABLE_CATCHMIND_ROOMS = true;

  var G = {
    board: Renju.emptyBoard(),
    turn: BLACK,
    lastMove: null,
    over: false,
    winner: 0,          // 0=미결/무승부, 1=흑, 2=백
    draw: false,
    seats: { black: null, white: null },   // 닉네임 저장
    timerSec: 30,
    moveDeadline: null,
    rev: 0,
    gameSeq: 0,
    history: [],
    aiLevel: null,
    recorded: false, resultId: null,
    started: false,
    lastPlayers: null,
    resultAt: null,
    manualPaused: false,
    paused: false,
    pausedRemainMs: null,
    resultInfo: null,
    winChatText: null,
    winningLine: null,
    winRevealUntil: null,
    drawAsk: null,       // { gseq, black: null|true|false, white: null|true|false } — 80수 자동 제안
    drawAskDone: false    // 자동 제안을 이미 물어봤는지(이번 판 1회)
  };
  var ADMIN = "구나";
  var DRAW_ASK_MOVES = 80;
  var REQUEST_COOLDOWN_MS = 10000;

  var me = { nick: "", isAdmin: false };
  var roster = [];
  var hostNick = null, hostSessionId = "", amHost = false, wasHost = false, netMode = false, connected = false;
  var roomHostEligible = true;
  var activityLoginLogged = false, activityLogoutLogged = false, activityRoomLeaves = {};
  var sessionAuthHash = "";
  var catchPersonalProfile = null;
  var catchPersonalProfileNick = "";
  var catchPersonalProfileRequest = null;
  var catchSelectedBoardFrameId = "";
  var CATCH_BOARD_FRAME_STORAGE_PREFIX = "catchmind_board_frame_v1:";

  var canvas, ctx, MARGIN = 28, GAP, RADIUS;
  var BOARD_SIZE = 450, boardPixelRatio = 1, boardResizeId = null, boardResizeBound = false;
  var STONE_SOURCE_INSET = 0.09;
  var WIN_REVEAL_MS = 3000;
  var stoneImages = { black: null, white: null, ready: false };
  var hostTimerId = null, dispTimerId = null;
  var GRACE_MS = 60000;
  var graceTimers = { black: null, white: null };
  var winShownSeq = -1, liveSeq = -1, resultCalcSeq = -1, omokWinChatSeq = -1, alkWinChatSeq = -1;
  var winRevealTimerId = null, winRevealAnimId = null;
  var voidReqFrom = null, voidReqGseq = 0, undoReqCtx = null;
  var beginReqCtx = null, swapReqCtx = null;
  var audioCtx = null, soundMuted = false, lastStoneCount = 0, stoneBuffer = null, stoneLoading = false, silenceEl = null;
  var lobbyAudioOnHold = false;
  var inoutBuffer = null, inoutLoading = false, prevNicks = [], joinedAt = 0, firstPresenceAt = 0;
  var displayRoster = [], awayMembers = {}, awayTimers = {}, explicitLeaves = {};
  var winBuffer = null, winLoading = false;
  var warnBuffer = null, warnLoading = false, lastWarnSec = -1, lastAlkWarnSec = -1;
  var seatBuffer = null, seatLoading = false, lastRoomSoundAt = 0;
  var leaveBuffer = null, leaveLoading = false;
  var hitBuffer = null, hitLoading = false, lastHitAt = 0;
  var alkRouletteBuffer = null, alkRouletteLoading = false;
  var prevSeats = { black: null, white: null }, seatSoundArmed = false;
  var oldestChatTs = null, loadingOlder = false, noMoreChat = false, chatLoadGeneration = 0;
  var sessionChat = [];
  var preview = null;
  var instantReplay = null;

  function $(id) { return document.getElementById(id); }
  function colorName(c) { return c === BLACK ? "black" : "white"; }
  function gameDef(id) { return window.GameCatalog && GameCatalog.get(id); }
  function gameFamily(id) {
    if (window.GameCatalog) return GameCatalog.family(id);
    return id === "omok" ? "omok" : "alk";
  }
  function isOmokFamily(id) { return gameFamily(id) === "omok"; }
  function isAlkFamily(id) { return gameFamily(id) === "alk"; }
  function activeFamily() { return gameFamily(curRoomGame || curGame || "omok"); }
  function gameController(id) {
    var def = gameDef(id) || gameDef(gameFamily(id));
    return def && def.controller ? window[def.controller] : null;
  }
  function activeController() { return gameController(curRoomGame || curGame); }
  function canSeeGame(id) {
    var def = window.GameCatalog && GameCatalog.get(id);
    if (def && def.ownerOnly && !isGunaAdmin()) return false;
    if (id === "alk_terr" && !ENABLE_ALK_TERRITORY) return false;
    if (id === "relay" && !ENABLE_RELAY) return false;
    return !!(window.GameCatalog ? GameCatalog.get(id) : id);
  }
  function canEnterGame(id) {
    var def = gameDef(id);
    return !(def && def.solo) && canSeeGame(id) && (id !== "catchmind" || ENABLE_CATCHMIND_ROOMS);
  }
  function canCreateGame(id) {
    if (!canEnterGame(id)) return false;
    var def = gameDef(id);
    return !(def && def.createAdminOnly && !me.isAdmin);
  }
  function canSelectGame(id) {
    var def = gameDef(id);
    return def && def.solo ? !!gameController(id) : canCreateGame(id);
  }
  function roomIsDiscoverable(id) {
    var def = gameDef(id);
    return !(def && def.discoverable === false);
  }
  function lobbyViewingValue(roomId, game) {
    return roomId && !roomIsDiscoverable(game) ? "private" : roomId;
  }
  function roomMemberLimit(id) {
    var def = gameDef(id);
    var limit = def && Math.floor(Number(def.maxRoomMembers));
    return limit > 0 ? limit : 0;
  }
  function roomHasSpace(roomId, game, notify) {
    var limit = roomMemberLimit(game);
    var room = rooms && rooms[roomId];
    if (!limit || !room || Math.max(0, Number(room.count) || 0) < limit) return true;
    if (notify) toast("방이 가득 찼어요 (" + limit + "/" + limit + ")");
    return false;
  }
  function visibleGameIds(ids) {
    return ids.filter(canSeeGame);
  }
  function rankableGames() {
    return visibleGameIds(window.GameCatalog ? GameCatalog.rankableIds() : ["omok", "alk", "alk_terr"]);
  }
  function lobbyRankGames() {
    return ["holdem"].concat(rankableGames().filter(function (id) { return id !== "holdem"; }));
  }
  function emptyScoreMap() {
    var out = {};
    rankableGames().forEach(function (id) { out[id] = {}; });
    return out;
  }
  function gameUi(id) {
    var def = gameDef(id) || gameDef(gameFamily(id));
    if (def) return def;
    if (window.GameCatalog) {
      return {
        screenId: null,
        roomStripId: null,
        chatLogId: null,
        chatInputId: null,
        chatOverlayId: null,
        onlineListId: null,
        onlineNumId: null
      };
    }
    return {
      screenId: id === "omok" ? "game" : "alkgame",
      roomStripId: id === "omok" ? "room-strip-omok" : "room-strip-alk",
      chatLogId: id === "omok" ? "chat-log" : "alk-chat-log",
      chatInputId: id === "omok" ? "chat-input" : "alk-chat-input",
      chatOverlayId: id === "omok" ? "chat-overlay" : "alk-chat-overlay",
      onlineListId: id === "omok" ? "online-list" : "alk-online-list",
      onlineNumId: id === "omok" ? "online-num" : "alk-online-num"
    };
  }
  function gameDefs() {
    return window.GameCatalog ? GameCatalog.all() : [gameUi("omok"), gameUi("alk")];
  }
  function hideGameScreens() {
    var seen = {};
    gameDefs().forEach(function (def) {
      if (!def || !def.screenId || seen[def.screenId]) return;
      seen[def.screenId] = true;
      var el = $(def.screenId); if (el) el.classList.add("hidden");
    });
  }
  function controllerApi() {
    return {
      me: function () {
        return {
          nick: me.nick,
          isAdmin: me.isAdmin,
          clientSessionId: currentClientSessionId(),
          catchLevel: catchPersonalLevel()
        };
      },
      roster: function () {
        if (netMode && displayRoster.length) return displayRoster.slice();
        return [{
          nick: me.nick,
          isAdmin: me.isAdmin,
          joinTs: myJoinTs || 0,
          clientSessionId: currentClientSessionId(),
          presenceSessionIds: [currentClientSessionId()],
          catchBoardFrameId: catchSelectedBoardFrameId,
          catchLevel: catchPersonalLevel()
        }];
      },
      isHost: function () { return !netMode || amHost; },
      host: function () { return hostNick || me.nick; },
      hostSessionId: function () { return hostSessionId || currentClientSessionId(); },
      clientSessionId: function () { return currentClientSessionId(); },
      roomId: function () { return curRoomId || ""; },
      roomName: function () { return curRoomTitle || curRoomId || ""; },
      roomGame: function () { return curRoomGame || curGame || ""; },
      holdemBuyIn: function () { return currentRoomHoldemBuyIn(); },
      isNet: function () { return netMode; },
      isConnected: function () { return !netMode || connected; },
      setHostEligible: function (eligible) {
        eligible = !!eligible;
        if (roomHostEligible === eligible) return;
        if (!eligible && amHost) myJoinTs = Math.max(Date.now(), myJoinTs + 1);
        roomHostEligible = eligible;
        if (netMode) Net.track(myMetaObj(null));
        if (lobbyMode && curRoomId) {
          Net.trackLobby(myMetaObj(lobbyViewingValue(curRoomId, curRoomGame)));
        }
      },
      send: function (msg) {
        if (netMode) Net.send(msg);
        else {
          var ctrl = activeController();
          if (ctrl && ctrl.onMessage) ctrl.onMessage(msg);
        }
      },
      sendWithResult: function (msg) {
        if (netMode && Net.sendWithResult) return Net.sendWithResult(msg);
        var ctrl = activeController();
        if (ctrl && ctrl.onMessage) ctrl.onMessage(msg, null);
        return Promise.resolve({ ok: true, status: "local" });
      },
      sendPrivate: function (nick, msg) {
        if (netMode) return Net.sendPrivate(nick, msg);
        var ctrl = activeController();
        if (nick === me.nick && ctrl && ctrl.onMessage) ctrl.onMessage(msg);
        return Promise.resolve({ ok: true, status: "local" });
      },
      sendHostInput: function (msg) {
        return !!(netMode && Net.sendDirectInput && Net.sendDirectInput(msg));
      },
      sendHostInputWithResult: function (msg) {
        if (netMode && Net.sendDirectInputWithResult) return Net.sendDirectInputWithResult(msg);
        return Promise.resolve({ ok: false, status: "unavailable" });
      },
      syncHostInputs: function (nicks) {
        if (netMode && Net.syncDirectInputs) Net.syncDirectInputs(nicks, me.nick, amHost);
      },
      sendChat: function (text, options) { return sendChatText(activeFamily(), text, options); },
      relayChat: function (nick, text, overlaySide) {
        nick = String(nick || "").slice(0, 40);
        text = String(text || "").trim().slice(0, 80);
        if (!nick || !text) return;
        overlaySide = overlaySide === "right" ? "right" : "";
        addChatTo("catchmind", nick, text, true, overlaySide);
        if (netMode) {
          Net.send({ t: "chat", game: "catchmind", nick: nick, text: text, relayBy: me.nick, overlaySide: overlaySide });
          if (window.Db) Db.addChatMsg(chatRoomOf("catchmind"), nick, text);
        }
      },
      showChat: function (nick, text, overlaySide) {
        addChatTo("catchmind", nick, text, true, overlaySide === "right" ? "right" : "");
      },
      showChatToast: function (nick, text, overlaySide, family) {
        pushOverlay(family || activeFamily(), nick, text, overlaySide);
      },
      playWarning: function () {
        initAudio();
        playSample(warnBuffer);
      },
      toast: toast,
      openRank: function () { openRank(curRoomGame || curGame); },
      openPlayers: function () { renderPlayersList(); openModal("players-modal"); },
      openMenu: openMenu,
      openBoardFramePicker: openCatchBoardFramePicker,
      getBoardFrameId: function () { return catchSelectedBoardFrameId; },
      showBoardFrame: showCatchBoardFrame,
      openRules: function () { showRules(curRoomGame || curGame); },
      openHoldemHands: function () { showHoldemHands(); },
      openHoldemRank: function () { openHoldemAssetRanking(); },
      leaveRoom: requestLeaveRoom,
      roomChanged: broadcastRoomOpen,
      galleryAuth: function () { return { nick: me.nick, hash: sessionAuthHash }; },
      loadCatchProfile: function (force) {
        return loadCatchPersonalProfile(!!force);
      },
      awardCatchmindXp: function (matchId, result, context) {
        if (!window.Db || !Db.awardCatchmindXp) return Promise.resolve({ ok: false, reason: "unavailable" });
        return Promise.resolve(Db.awardCatchmindXp(
          { nick: me.nick, hash: sessionAuthHash },
          matchId,
          result,
          context
        ));
      },
      voteCatchmindMvp: function (matchId, nominee) {
        if (!window.Db || !Db.voteCatchmindMvp) return Promise.resolve({ ok: false, reason: "unavailable" });
        return Promise.resolve(Db.voteCatchmindMvp(
          { nick: me.nick, hash: sessionAuthHash },
          matchId,
          nominee
        ));
      },
      getCatchmindMvpResult: function (matchId) {
        if (!window.Db || !Db.getCatchmindMvpResult) return Promise.resolve({ ok: false, reason: "unavailable" });
        return Promise.resolve(Db.getCatchmindMvpResult(
          { nick: me.nick, hash: sessionAuthHash },
          matchId
        ));
      },
      loadMatchDrawings: function (matchId) {
        if (!window.Db || !Db.getCatchmindMatchDrawings) return Promise.resolve({ ok: false, rows: [] });
        return Db.getCatchmindMatchDrawings({ nick: me.nick, hash: sessionAuthHash }, matchId);
      },
      saveDrawing: function (drawing) {
        if (!window.Db || !Db.saveCatchmindDrawing) return Promise.resolve({ ok: false, reason: "unavailable" });
        return Promise.resolve(Db.saveCatchmindDrawing({ nick: me.nick, hash: sessionAuthHash }, drawing));
      },
      loadGallery: function (mode, offset, limit, drawer, includeDrawers) {
        if (!window.Db || !Db.getCatchmindGallery) return Promise.resolve({ ok: false, reason: "unavailable", rows: [] });
        return Promise.resolve(Db.getCatchmindGallery({ nick: me.nick, hash: sessionAuthHash }, mode, offset, limit, drawer, includeDrawers));
      },
      toggleGalleryFavorite: function (drawingId, favorite) {
        if (!window.Db || !Db.toggleCatchmindFavorite) return Promise.resolve({ ok: false, reason: "unavailable" });
        return Promise.resolve(Db.toggleCatchmindFavorite({ nick: me.nick, hash: sessionAuthHash }, drawingId, favorite));
      },
      saveRelayAlbum: function (album) {
        if (!window.Db || !Db.saveRelayAlbum) return Promise.resolve({ ok: false, reason: "unavailable" });
        return Promise.resolve(Db.saveRelayAlbum({ nick: me.nick, hash: sessionAuthHash }, album));
      },
      loadRelayAlbums: function (offset, limit) {
        if (!window.Db || !Db.getRelayAlbums) return Promise.resolve({ ok: false, reason: "unavailable", rows: [] });
        return Promise.resolve(Db.getRelayAlbums({ nick: me.nick, hash: sessionAuthHash }, offset, limit));
      },
      loadRelayAlbum: function (albumId) {
        if (!window.Db || !Db.getRelayAlbum) return Promise.resolve({ ok: false, reason: "unavailable" });
        return Promise.resolve(Db.getRelayAlbum({ nick: me.nick, hash: sessionAuthHash }, albumId));
      }
    };
  }

  function reasonText(r) {
    if (r === "overline") return "장목(6목 이상)은 흑 금수예요.";
    if (r === "double_four") return "사사(4·4)는 흑 금수예요.";
    if (r === "double_three") return "삼삼(3·3)은 흑 금수예요.";
    if (r === "occupied") return "이미 돌이 있어요.";
    return "여기엔 둘 수 없어요.";
  }

  function recordActivity(type, details) {
    if (!me.nick || !window.Db || !Db.recordActivity) return Promise.resolve(null);
    return Promise.resolve(Db.recordActivity(me.nick, type, details)).catch(function () { return null; });
  }
  function logLoginOnce() {
    if (activityLoginLogged) return;
    activityLoginLogged = true;
    recordActivity("login");
  }
  function currentRoomActivity() {
    if (!curRoomId) return null;
    return {
      roomId: curRoomId,
      roomName: curRoomTitle || curRoomId,
      game: curRoomGame || curGame || "",
      visitKey: curRoomId + ":" + (myJoinTs || 0)
    };
  }
  function logRoomLeave(info) {
    if (!info || !info.roomId) return Promise.resolve(null);
    var key = info.visitKey || (info.roomId + ":" + (myJoinTs || 0));
    if (activityRoomLeaves[key]) return Promise.resolve(null);
    activityRoomLeaves[key] = true;
    return recordActivity("room_leave", info);
  }
  async function logoutAndReload() {
    if (activityLogoutLogged) return;
    if (window.MemberAccessWatch) MemberAccessWatch.stop();
    activityLogoutLogged = true;
    var button = $("logout-btn");
    if (button) button.disabled = true;
    var roomInfo = currentRoomActivity();
    var activityFinish = roomInfo
      ? logRoomLeave(roomInfo).then(function () { return recordActivity("logout"); })
      : recordActivity("logout");
    var leaseFinish = releaseOwnedRoomLease(curRoomId);
    var finish = Promise.all([activityFinish, leaseFinish]);
    try { await withTimeout(finish, 1800); } catch (e) {}
    clearAuth();
    location.reload();
  }

  // ---------- 로그인/입장 ----------
  async function enter() {
    initAudio();
    var nick = $("nick").value.trim();
    var pw = $("pw").value;
    if (!nick) { $("nick").focus(); return; }
    if (!pw) { setLoginMsg("비밀번호를 입력하세요."); $("pw").focus(); return; }
    $("enter-btn").disabled = true;
    setLoginMsg("접속 중…");
    try {
      if (window.Db) {
        await Db.ensureAdmin();
        var res = await Db.login(nick, pw);
        if (!res.ok) {
          setLoginMsg(
            res.reason === "badpw" ? "비밀번호가 틀렸어요." :
            res.reason === "departed" ? "회원관리에서 탈퇴 처리된 계정이에요. 운영자에게 확인해 주세요." :
            res.reason === "not_allowed" ? "모임 명단에 없는 닉네임이에요. 철자를 확인하거나 관리자에게 요청하세요." :
            ("오류: " + (res.msg || res.reason))
          );
          $("enter-btn").disabled = false;
          return;
        }
        me.nick = nick;
        me.isAdmin = !!(res.account && res.account.is_admin);
        loadStoredNickColor();
        sessionAuthHash = window.Db && Db.hashPw ? await Db.hashPw(pw) : "";
        await saveAuth(nick, pw);
        setLoginMsg("");
        showLobby();
        if (res.created) toast("가입 완료! 다음부턴 같은 비번으로 로그인");
        else if (res.reset) toast("비번이 새로 설정됐어요");
      } else {
        me.nick = nick; me.isAdmin = (nick === "구나");
        loadStoredNickColor();
        showLobby();
      }
    } catch (e) {
      setLoginMsg("접속 오류: " + e.message);
      $("enter-btn").disabled = false;
    }
  }
  function setLoginMsg(m) { $("login-msg").textContent = m || ""; }

  var AUTH_KEY = "omok_auth";
  async function saveAuth(nick, pw) {
    try {
      var keep = $("remember-me") && $("remember-me").checked;
      if (keep && window.Db && Db.hashPw) {
        var h = await Db.hashPw(pw);
        localStorage.setItem(AUTH_KEY, JSON.stringify({ nick: nick, h: h }));
      } else {
        localStorage.removeItem(AUTH_KEY);
      }
    } catch (e) {}
  }
  function clearAuth() {
    sessionAuthHash = "";
    try { localStorage.removeItem(AUTH_KEY); } catch (e) {}
  }
  async function tryAutoLogin() {
    var saved;
    try { saved = JSON.parse(localStorage.getItem(AUTH_KEY) || "null"); } catch (e) { clearAuth(); return; }
    if (!saved || !saved.nick || !saved.h || !window.Db || !Db.loginHash) return;
    if ($("nick")) $("nick").value = saved.nick;
    setLoginMsg("자동 로그인 중…");
    try {
      await Db.ensureAdmin();
      var res = await Db.loginHash(saved.nick, saved.h);
      if (res.ok) {
        me.nick = saved.nick;
        me.isAdmin = !!(res.account && res.account.is_admin);
        loadStoredNickColor();
        sessionAuthHash = saved.h;
        setLoginMsg("");
        showLobby();
      } else {
        clearAuth();
        setLoginMsg("");
      }
    } catch (e) { setLoginMsg(""); }
  }

  var myJoinTs = 0;
  var NICK_COLOR_STORAGE_PREFIX = "dongne_nick_color_v1:";
  var myNickColor = "";
  var nickColorOverrides = Object.create(null);
  function currentClientSessionId() {
    return window.Net && Net.clientSessionId ? String(Net.clientSessionId).slice(0, 96) : "local";
  }
  function sanitizeNickColor(value) {
    value = String(value || "").trim();
    return /^#[0-9a-fA-F]{6}$/.test(value) ? value.toLowerCase() : "";
  }
  function nickColorStorageKey(nick) {
    return NICK_COLOR_STORAGE_PREFIX + encodeURIComponent(String(nick || "").slice(0, 80));
  }
  function loadStoredNickColor() {
    var color = "";
    try { color = sanitizeNickColor(localStorage.getItem(nickColorStorageKey(me.nick)) || ""); } catch (e) { color = ""; }
    myNickColor = color;
    if (me.nick) {
      if (color) nickColorOverrides[me.nick] = color;
      else delete nickColorOverrides[me.nick];
    }
  }
  function storeMyNickColor(color) {
    color = sanitizeNickColor(color);
    myNickColor = color;
    if (me.nick) {
      if (color) nickColorOverrides[me.nick] = color;
      else delete nickColorOverrides[me.nick];
      try {
        if (color) localStorage.setItem(nickColorStorageKey(me.nick), color);
        else localStorage.removeItem(nickColorStorageKey(me.nick));
      } catch (e) {}
    }
  }
  function updateNickColorMap(list) {
    (list || []).forEach(function (member) {
      if (!member || !member.nick) return;
      var color = sanitizeNickColor(member.nickColor);
      if (color) nickColorOverrides[member.nick] = color;
      else if (member.nick !== me.nick) delete nickColorOverrides[member.nick];
    });
    if (me.nick && myNickColor) nickColorOverrides[me.nick] = myNickColor;
  }
  function renderNickColorControls() {
    var name = $("menu-nick-color-name");
    var input = $("menu-nick-color-input");
    var preview = $("menu-nick-color-preview");
    var reset = $("menu-nick-color-reset");
    var display = me.nick || "닉네임";
    var active = sanitizeNickColor(myNickColor);
    var shown = active || nickColor(display);
    if (name) {
      name.textContent = display;
      name.style.color = shown;
    }
    if (preview) preview.style.background = shown;
    if (input) input.value = active || "#7dd3fc";
    if (reset) reset.disabled = !active;
  }
  function syncNickColorPresence() {
    updateNickColorMap([{ nick: me.nick, nickColor: myNickColor }]);
    if (window.Net) {
      if (netMode && Net.track) Net.track(myMetaObj(null));
      if (lobbyMode && Net.trackLobby) Net.trackLobby(myMetaObj(lobbyViewingValue(curRoomId || null, curRoomGame)));
    }
    renderNickColorControls();
    renderLobbyOnline();
    renderPresenceUI();
    renderPlayersList();
    renderPresenceMonitor();
    updateTurnUI();
    renderAlkUI();
  }
  function setMyNickColor(value) {
    storeMyNickColor(value);
    syncNickColorPresence();
  }
  function myMetaObj(v) {
    return {
      nick: me.nick,
      isAdmin: me.isAdmin,
      joinTs: myJoinTs,
      viewing: v,
      hostEligible: roomHostEligible,
      clientSessionId: currentClientSessionId(),
      nickColor: myNickColor,
      catchBoardFrameId: catchSelectedBoardFrameId,
      catchLevel: catchPersonalLevel()
    };
  }
  function appConnect() {
    if (window.MemberAccessWatch && window.Db && Db.getMemberAccess) {
      MemberAccessWatch.start(me.nick, Db.getMemberAccess, logoutAndReload);
    }
    joinedAt = Date.now();
    firstPresenceAt = 0;
    myJoinTs = Date.now();
    lobbyPresenceStale = true;
    lobbyPresenceInitialized = false;
    lobbyPresenceLastSyncAt = 0;
    lobbyMode = Net.initLobby(
      myMetaObj(null),
      {
        onReady: onLobbyReady,
        onMessage: onLobbyMessage,
        onPresence: onLobbyPresence,
        onStatus: onLobbyStatus,
        onTrackStatus: renderPresenceMonitor
      }
    );
    if (!lobbyMode) setLobbyConn("local");
  }
  var lobbyConnected = false;
  function isRecommendedChromeBrowser() {
    var ua = navigator.userAgent || "";
    var vendor = navigator.vendor || "";
    var lower = ua.toLowerCase();
    if (lower.indexOf("kakaotalk") !== -1) return false;
    if (/\bwv\b|; wv\)/i.test(ua)) return false;
    if (lower.indexOf("samsungbrowser") !== -1 || lower.indexOf("naver") !== -1 || lower.indexOf("whale") !== -1) return false;
    if (/edg|opr|opera|firefox|fxios/i.test(ua)) return false;
    if (/CriOS/i.test(ua)) return true;
    return /Chrome/i.test(ua) && /Google/i.test(vendor) && !/Chromium/i.test(ua);
  }
  function chromeDownloadUrl() {
    var ua = navigator.userAgent || "";
    if (/Android/i.test(ua)) return "https://play.google.com/store/apps/details?id=com.android.chrome";
    if (/iPhone|iPad|iPod/i.test(ua)) return "https://apps.apple.com/us/app/google-chrome/id535886823";
    return "https://www.google.com/chrome/";
  }
  function copyCurrentLinkForChrome() {
    var url = location.href;
    function done(ok) {
      toast(ok ? "현재 링크를 복사했어요. Chrome 주소창에 붙여넣어 주세요." : "복사가 안 됐어요. 주소창의 링크를 직접 복사해 주세요.", ok ? 2600 : 3200);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(function () { done(true); }, function () { done(false); });
      return;
    }
    try {
      var ta = document.createElement("textarea");
      ta.value = url;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.left = "-9999px";
      document.body.appendChild(ta);
      ta.select();
      done(document.execCommand("copy"));
      document.body.removeChild(ta);
    } catch (e) {
      done(false);
    }
  }
  function updateLobbyChromeWarning() {
    var box = $("lobby-chrome-warning");
    var link = $("lobby-chrome-download");
    if (!box) return;
    var show = !isRecommendedChromeBrowser();
    box.classList.toggle("hidden", !show);
    if (link) link.href = chromeDownloadUrl();
  }
  function startSoloGame(id) {
    var def = gameDef(id), ctrl = gameController(id);
    if (!def || !def.solo || !canSeeGame(id) || !ctrl || !$("lobby") || $("lobby").classList.contains("hidden")) return;
    if (!sessionAuthHash || !me.nick) {
      toast("게임방 계정에 로그인한 뒤 이용해 주세요.");
      return;
    }
    var screen = $(def.screenId);
    $("create-modal").classList.add("hidden");
    $("lobby").classList.add("hidden");
    screen.classList.remove("hidden");
    async function foodRequest(name, params, signal) {
      if (!sessionAuthHash || !me.nick || screen.classList.contains("hidden")) throw new Error("account");
      if (!window.SB) throw new Error("connection");
      var body = Object.assign({ p_nick: me.nick, p_hash: sessionAuthHash }, params);
      var config = window.OMOK_CONFIG;
      // Start the write in the click handler itself, before the first await. Use the
      // same endpoint and headers for the preview, so CORS is already negotiated.
      // Only an explicit send outlives the page. Never replay a send on unload.
      if ((name === "food_hunt_share" || name === "animal_pang") && config && config.SUPABASE_URL && config.SUPABASE_ANON_KEY && window.fetch) {
        var sending = body.p_send === true || (name === "animal_pang" && body.p_action !== "board");
        var response = await window.fetch(new URL("/rest/v1/rpc/" + name, config.SUPABASE_URL), {
          method: "POST",
          headers: { apikey: config.SUPABASE_ANON_KEY, "Content-Type": "application/json" },
          credentials: "omit",
          redirect: "error",
          referrerPolicy: "no-referrer",
          keepalive: sending,
          signal: sending ? undefined : signal,
          body: JSON.stringify(body)
        });
        if (!response.ok) throw new Error("connection");
        var receipt = await response.json();
        if (!receipt) throw new Error("connection");
        if (receipt.error) throw new Error(receipt.error);
        return receipt;
      }
      var request = window.SB.rpc(name, body);
      var result = await (request.abortSignal ? request.abortSignal(signal) : request);
      if (result.error || !result.data) throw new Error("connection");
      if (result.data.error) throw new Error(result.data.error);
      return result.data;
    }
    function leaveSolo() {
      screen.classList.add("hidden");
      $("lobby").classList.remove("hidden");
      refreshDailyBoards();
      $("lobby").querySelector('[data-game="' + id + '"]').focus({ preventScroll: true });
    }
    if (id === "animal") {
      var player = me.nick;
      var restoreLobbyAudio = pauseLobbyAudio();
      return ctrl.enter(screen, {
        nickname: player, assetUrl: localAssetUrl,
        leave: function () {
          leaveSolo();
          restoreLobbyAudio();
        },
        request: function (action, day, run, stats, signal) {
          if (!canSeeGame(id) || me.nick !== player) throw new Error("account");
          return foodRequest("animal_pang", {
            p_action: action, p_day: day, p_run: run, p_stats: stats
          }, signal);
        }
      });
    }
    ctrl.enter(screen, {
      assetUrl: localAssetUrl,
      canTest: isGunaAdmin(),
      trial: function (signal) {
        if (!isGunaAdmin()) throw new Error("account");
        return foodRequest("food_hunt_trial", {}, signal);
      },
      play: function (day, cell, signal) {
        return foodRequest("food_hunt_daily", { p_day: day, p_cell: cell }, signal);
      },
      collection: function (signal) {
        return foodRequest("food_hunt_collection", {}, signal);
      },
      share: function (day, send, signal) {
        return foodRequest("food_hunt_share", { p_day: day, p_send: send === true }, signal);
      },
      standings: function (day, signal) {
        return foodRequest("food_hunt_standings", { p_day: day }, signal);
      },
      leave: leaveSolo
    });
  }
  // Both lobby previews read existing standings only. Opening the lobby never creates a run.
  var dailyBoards = {}, dailyTab = "animal", dailyRequest = 0, dailyTimer, dailyFetchedAt = 0;
  var dailyGames = ["animal", "food"];
  function dailyScore(id, person) {
    return id === "animal" ? person.best.toLocaleString("ko-KR") + "점" : person.tries + "번";
  }
  function renderDailyBoards() {
    var rows = [];
    dailyGames.forEach(function (id) {
      var board = dailyBoards[id];
      var status = id === "animal" ? "최고 점수에 도전" : "하루 한 판";
      if (board) {
        var mine = board.find(function (p) { return p.nickname === me.nick; });
        if (!mine) status = "오늘 첫 도전";
        else if (id === "animal") status = mine.place ? "내 최고 " + dailyScore(id, mine) : "도전 중";
        else status = mine.place ? dailyScore(id, mine) + " 만에 성공" : mine.found + "/3개 찾음";
        var top = board.filter(function (p) { return p.place === 1; });
        if (top.length) {
          var more = top.length > 1 ? " 외 " + (top.length - 1) + "명" : "";
          rows.push('<button class="dn-top" data-daily="' + id + '">'
            + '<i aria-hidden="true" class="' + (id === "animal" ? 'dn-cat' : 'dn-donut') + '"></i>'
            + '<strong><em>' + gameName(id) + (more ? " 공동" : " ") + '1위</em>' + esc(top[0].nickname) + more
            + '</strong><b>' + dailyScore(id, top[0]) + '</b><svg class="dn-line"><use href="#dn-next"/></svg></button>');
        }
      }
      $("daily-" + id + "-status").textContent = status;
    });
    $("daily-leaders").innerHTML = rows.join("");
    $("lobby-scores").hidden = rows.length === 0;
    if (!$("daily-modal").classList.contains("hidden")) renderDailyList();
  }
  function renderDailyList() {
    $("daily-tabs").querySelectorAll("button").forEach(function (button) {
      button.setAttribute("aria-pressed", String(button.dataset.daily === dailyTab));
    });
    var board = dailyBoards[dailyTab];
    var finished = (board || []).filter(function (p) { return p.place; });
    if (!finished.length) {
      $("daily-rows").textContent = board ? "오늘 첫 기록에 도전해 보세요!" :
        board === null ? "기록을 불러오지 못했어요." : "순위를 불러오는 중…";
      return;
    }
    $("daily-rows").innerHTML = finished.map(function (p) {
      return '<div class="dn-result' + (p.nickname === me.nick ? ' mine' : '') + '"><b>' + Number(p.place)
        + '위</b><span>' + esc(p.nickname) + '</span><strong>' + dailyScore(dailyTab, p) + '</strong></div>';
    }).join("");
  }
  function refreshDailyBoards() {
    if (!window.SB || !SB.rpc || !sessionAuthHash || !me.nick || $("lobby").classList.contains("hidden")) return;
    var seq = ++dailyRequest;
    var player = me.nick;
    dailyFetchedAt = Date.now();
    clearTimeout(dailyTimer);
    var untilMidnight = 86400000 - (dailyFetchedAt + 9 * 3600000) % 86400000;
    dailyTimer = setTimeout(function () {
      dailyBoards = {};
      renderDailyBoards();
      refreshDailyBoards();
    }, untilMidnight + 300);
    dailyGames.forEach(async function (id) {
      if (!canSeeGame(id) || !canSelectGame(id)) return;
      var params = { p_nick: player, p_hash: sessionAuthHash };
      var controller = new AbortController();
      var timer = setTimeout(function () { controller.abort(); }, 8000);
      var board = null;
      try {
        if (id === "animal") params.p_action = "board";
        var request = SB.rpc(id === "animal" ? "animal_pang" : "food_hunt_standings", params);
        var result = await (request.abortSignal ? request.abortSignal(controller.signal) : request);
        if (!result.error && result.data && Array.isArray(result.data.people)) board = result.data.people;
      } catch (e) {
        // A missing preview must not block launching either game.
      } finally {
        clearTimeout(timer);
      }
      if (seq !== dailyRequest || player !== me.nick) return;
      dailyBoards[id] = board;
      renderDailyBoards();
    });
  }
  function bindDailyBoards() {
    function openDaily(id) {
      dailyTab = id;
      openModal("daily-modal");
      renderDailyList();
      if (Date.now() - dailyFetchedAt > 15000 || dailyBoards[id] === null) refreshDailyBoards();
    }
    $("daily-more").addEventListener("click", function () {
      var first = $("daily-leaders").querySelector("[data-daily]");
      if (first) openDaily(first.dataset.daily);
    });
    ["daily-leaders", "daily-tabs"].forEach(function (id) {
      $(id).addEventListener("click", function (event) {
        var button = event.target.closest("[data-daily]");
        if (button) openDaily(button.dataset.daily);
      });
    });
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden && Date.now() - dailyFetchedAt > 30000) refreshDailyBoards();
    });
  }
  function showLobby() {
    if (window.Db && Db.retryGameResults) Db.retryGameResults(me.nick, onGameResultStatus);
    $("entry").classList.add("hidden");
    hideGameScreens();
    $("lobby").classList.remove("hidden");
    document.body.classList.toggle("is-admin", me.isAdmin);
    updateLobbyChromeWarning();
    renderLobbyGames();
    refreshDailyBoards();
    prepareCatchPersonalState();
    if ($("lobby-feedback-label")) {
      $("lobby-feedback-label").textContent = me.isAdmin ? "버그·의견 접수함" : "버그·좋은 의견 보내기";
    }
    if (startCatchmindUiPreview() || startRelayUiPreview()) {
      logLoginOnce();
      return;
    }
    if (!lobbyConnected) { lobbyConnected = true; appConnect(); startRoomKeeper(); }
    loadCatchPersonalProfile(false);
    renderNickColorControls();
    renderRoomList();
    updateOnlineCounts(); renderLobbyOnline();
    refreshFeedbackBadge();
    checkFeedbackCompletionNotices();
    logLoginOnce();
    restoreOwnedRoomLease();
  }
  var curGame = null, curRoomGame = null, omokStarted = false, alkStarted = false;
  var A = {
    seats: { black: null, white: null }, turn: "b", started: false, over: false, winner: null,
    seq: 0, gameSeq: 0, recorded: false, resultId: null, paused: false, winChatText: null,
    mapId: "base", mapObjects: [], mapMode: "random",
    timerSec: 5, moveDeadline: null, pausedRemainMs: null
  };
  var alkInited = false;
  var alkGrace = { black: null, white: null };
  var scoreMap = emptyScoreMap();
  // ---------- 로비 ----------
  var lobbyMode = false, lobbyRoster = [], rooms = {}, roomFilter = "all";
  var lobbyConnectionStatus = "IDLE", lobbyPresenceStale = true, lobbyPresenceLastSyncAt = 0;
  var lobbyPresenceInitialized = false, lobbyPresenceEvents = [], presenceMonitorTicker = null;
  var realtimeHeartbeat = window.DONGNE_REALTIME_HEALTH || { status: "unknown", latency: null, at: 0 };
  var curRoomId = null, curRoomTitle = "", roomCreatedTs = 0;
  var ROOM_LEASE_STORAGE_KEY = "dongne_owned_room_lease_v1";
  var HOLDEM_CREATE_SELECTION_STORAGE_PREFIX = "dongne_holdem_create_selection:";
  var HOLDEM_CHIP_UNIT = 100;
  var HOLDEM_INITIAL_ASSETS = 100000;
  var HOLDEM_MIN_BUY_IN = 10000;
  var HOLDEM_FREE_REFILL_ASSET_LIMIT = 20000;
  var HOLDEM_MAX_BUY_IN = 100000;
  var HOLDEM_DEFAULT_BUY_IN = 30000;
  var HOLDEM_BUY_IN_OPTIONS = [
    { amount: 15000, title: "라이트", minBuyIn: 10000, maxBuyIn: 20000, smallBlind: 100, bigBlind: 200 },
    { amount: 30000, title: "스탠다드", minBuyIn: 20000, maxBuyIn: 40000, smallBlind: 200, bigBlind: 400 },
    { amount: 75000, title: "하이롤러", minBuyIn: 50000, maxBuyIn: 100000, smallBlind: 500, bigBlind: 1000 }
  ];
  var roomLease = null, roomLeaseTimer = null, roomCreatePending = false, roomLeaseRestorePending = false;
  var holdemWalletProfile = null, holdemWalletPending = false, holdemWalletRefillPending = false;
  var holdemWalletNick = "", holdemWalletRequestSeq = 0;
  var createHoldemBuyIn = 0;
  var activeCreateHoldemMode = "ring";

  function normalizeHoldemBuyIn(value, fallback) {
    var amount = Math.floor(Number(value) || 0);
    for (var i = 0; i < HOLDEM_BUY_IN_OPTIONS.length; i++) {
      if (amount === HOLDEM_BUY_IN_OPTIONS[i].amount) return amount;
    }
    return fallback == null ? 0 : fallback;
  }
  function holdemBuyInOption(amount) {
    amount = Math.floor(Number(amount) || 0);
    for (var i = 0; i < HOLDEM_BUY_IN_OPTIONS.length; i++) {
      if (HOLDEM_BUY_IN_OPTIONS[i].amount === amount) return HOLDEM_BUY_IN_OPTIONS[i];
    }
    return null;
  }
  function selectedCreateHoldemBuyIn() {
    var option = holdemBuyInOption(createHoldemBuyIn);
    return option ? option.amount : 0;
  }
  function currentRoomHoldemBuyIn() {
    if (curRoomGame !== "holdem_ring") return 0;
    if (roomLease && roomLease.roomId === curRoomId) {
      return normalizeHoldemBuyIn(roomLease.buyIn);
    }
    var room = curRoomId && rooms ? rooms[curRoomId] : null;
    return room ? normalizeHoldemBuyIn(room.buyIn) : 0;
  }
  function holdemBuyInForBalance(balance, preferred) {
    var available = Math.max(0, Math.floor(Number(balance) || 0));
    var selected = holdemBuyInOption(preferred);
    return selected && selected.minBuyIn <= available ? selected.amount : 0;
  }
  function holdemBlindLabel(amount) {
    var option = holdemBuyInOption(amount) || HOLDEM_BUY_IN_OPTIONS[0];
    return "SB " + option.smallBlind.toLocaleString("ko-KR") +
      "원 / BB " + option.bigBlind.toLocaleString("ko-KR") + "원";
  }
  function holdemBuyInRangeLabel(amount) {
    var option = holdemBuyInOption(amount) || HOLDEM_BUY_IN_OPTIONS[0];
    return formatHoldemAsset(option.minBuyIn) + "~" + formatHoldemAsset(option.maxBuyIn);
  }
  function holdemRingSummaryLabel(amount) {
    var option = holdemBuyInOption(amount) || HOLDEM_BUY_IN_OPTIONS[0];
    return option.title + " · " + holdemBuyInRangeLabel(amount) +
      " · BB " + option.bigBlind.toLocaleString("ko-KR") + " · 최대 8명";
  }

  function holdemCreateSelectionStorageKey() {
    return HOLDEM_CREATE_SELECTION_STORAGE_PREFIX + encodeURIComponent(String(me.nick || "").slice(0, 40));
  }
  function readStoredHoldemCreateSelection() {
    if (!me.nick) return null;
    try {
      var saved = JSON.parse(localStorage.getItem(holdemCreateSelectionStorageKey()) || "null");
      if (!saved || saved.version !== 1) return null;
      return {
        mode: "ring",
        speed: "normal",
        buyIn: normalizeHoldemBuyIn(saved.buyIn)
      };
    } catch (e) {
      return null;
    }
  }
  function storeHoldemCreateSelection(mode, speed, buyIn) {
    if (!me.nick) return;
    try {
      localStorage.setItem(holdemCreateSelectionStorageKey(), JSON.stringify({
        version: 1,
        mode: "ring",
        speed: "normal",
        buyIn: normalizeHoldemBuyIn(buyIn, createHoldemBuyIn)
      }));
    } catch (e) {}
  }
  function restoreHoldemCreateSelection() {
    createHoldemBuyIn = 0;
    activeCreateHoldemMode = "ring";
    return null;
  }

  function readStoredRoomLease() {
    var saved;
    try { saved = JSON.parse(sessionStorage.getItem(ROOM_LEASE_STORAGE_KEY) || "null"); }
    catch (e) { clearStoredRoomLease(); return null; }
    if (!saved || saved.nick !== me.nick || !saved.roomId || !saved.roomName || !saved.game ||
        !/^[a-zA-Z0-9_-]{16,100}$/.test(String(saved.token || ""))) {
      if (saved) clearStoredRoomLease();
      return null;
    }
    return {
      roomId: String(saved.roomId).slice(0, 80),
      roomName: String(saved.roomName).slice(0, 80),
      game: String(saved.game).slice(0, 30),
      buyIn: saved.game === "holdem_ring"
        ? normalizeHoldemBuyIn(saved.buyIn)
        : 0,
      token: String(saved.token).slice(0, 100),
      createdTs: Math.max(0, Number(saved.createdTs) || 0)
    };
  }
  function storeRoomLease(lease) {
    if (!lease || !me.nick) return;
    try {
      sessionStorage.setItem(ROOM_LEASE_STORAGE_KEY, JSON.stringify({
        nick: me.nick,
        roomId: lease.roomId,
        roomName: lease.roomName,
        game: lease.game,
        buyIn: lease.game === "holdem_ring"
          ? normalizeHoldemBuyIn(lease.buyIn)
          : 0,
        token: lease.token,
        createdTs: lease.createdTs || roomCreatedTs || Date.now()
      }));
    } catch (e) {}
  }
  function clearStoredRoomLease(roomId) {
    try {
      if (roomId) {
        var saved = JSON.parse(sessionStorage.getItem(ROOM_LEASE_STORAGE_KEY) || "null");
        if (saved && saved.roomId && saved.roomId !== roomId) return;
      }
      sessionStorage.removeItem(ROOM_LEASE_STORAGE_KEY);
    } catch (e) {
      try { sessionStorage.removeItem(ROOM_LEASE_STORAGE_KEY); } catch (_e) {}
    }
  }
  function roomLeaseAuth() { return { nick: me.nick, hash: sessionAuthHash }; }
  function roomLeaseToken() {
    var bytes = new Uint8Array(16);
  if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(bytes);
    else for (var i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    return Array.prototype.map.call(bytes, function (value) { return value.toString(16).padStart(2, "0"); }).join("");
  }
  function stopRoomLeaseHeartbeat() {
    if (roomLeaseTimer) { clearInterval(roomLeaseTimer); roomLeaseTimer = null; }
  }
  function releaseOwnedRoomLease(roomId) {
    if (!roomLease || roomLease.roomId !== roomId) return Promise.resolve(null);
    var lease = roomLease;
    roomLease = null;
    stopRoomLeaseHeartbeat();
    clearStoredRoomLease(roomId);
    if (window.Db && Db.releaseRoomLease) {
      return Promise.resolve(Db.releaseRoomLease(roomLeaseAuth(), lease)).catch(function () { return null; });
    }
    return Promise.resolve(null);
  }
  async function renewOwnedRoomLease() {
    if (!roomLease || roomLease.roomId !== curRoomId || !window.Db || !Db.renewRoomLease) return;
    var lease = roomLease;
    var result;
    try { result = await Db.renewRoomLease(roomLeaseAuth(), lease); }
    catch (e) { return; }
    if (!roomLease || roomLease.token !== lease.token || !result || result.reason !== "lost") return;
    roomLease = null;
    stopRoomLeaseHeartbeat();
    clearStoredRoomLease(lease.roomId);
    toast("이 계정의 방 소유권이 다른 접속으로 넘어가 방을 닫았어요", 4500);
    if (curRoomId === lease.roomId) leaveRoomToLobby();
  }
  function startRoomLeaseHeartbeat() {
    stopRoomLeaseHeartbeat();
    roomLeaseTimer = setInterval(renewOwnedRoomLease, 15000);
  }
  async function restoreOwnedRoomLease() {
    if (roomLeaseRestorePending || roomLease || curRoomId) return;
    var lease = readStoredRoomLease();
    if (!lease || !window.Db || !Db.claimRoomLease || !sessionAuthHash) return;
    if (!canCreateGame(lease.game)) { clearStoredRoomLease(lease.roomId); return; }
    roomLeaseRestorePending = true;
    var claimed;
    try { claimed = await Db.claimRoomLease(roomLeaseAuth(), lease); }
    catch (e) { claimed = null; }
    roomLeaseRestorePending = false;
    if (!claimed || !claimed.ok) {
      if (claimed && (claimed.reason === "already_owned" || claimed.reason === "forbidden")) clearStoredRoomLease(lease.roomId);
      return;
    }
    if (lease.game === "holdem_ring") {
      lease.buyIn = normalizeHoldemBuyIn(claimed.buyIn, lease.buyIn);
    }
    roomLease = lease;
    if (curRoomId) {
      releaseOwnedRoomLease(lease.roomId);
      return;
    }
    roomCreatedTs = lease.createdTs || Date.now();
    if (enterRoom(lease.roomId, lease.game, lease.roomName)) {
      startRoomLeaseHeartbeat();
      toast("새로고침 전 방으로 돌아왔어요", 3200);
    } else releaseOwnedRoomLease(lease.roomId);
  }

  function lobbyPresenceMap(list) {
    var map = Object.create(null);
    (list || []).forEach(function (member) {
      if (member && member.nick) map[member.nick] = member;
    });
    return map;
  }
  function lobbyViewingLocation(viewing) {
    if (!viewing) return "로비";
    if (viewing === "private") return "비공개 게임";
    var room = rooms[viewing];
    if (!room) return "게임방";
    var title = String(room.name || "").trim();
    return gameName(room.game) + (title ? " · " + title : "");
  }
  function lobbyPresenceLocation(member) {
    if (!member) return "로비";
    var viewings = Array.isArray(member.presenceViewings) && member.presenceViewings.length
      ? member.presenceViewings
      : [member.viewing || ""];
    var labels = [];
    viewings.forEach(function (viewing) {
      var label = lobbyViewingLocation(viewing);
      if (labels.indexOf(label) < 0) labels.push(label);
    });
    return labels.join(" / ") || "로비";
  }
  function addLobbyPresenceEvent(type, nick, detail) {
    lobbyPresenceEvents.unshift({
      type: type,
      nick: String(nick || "").slice(0, 40),
      detail: String(detail || "").slice(0, 100),
      at: Date.now()
    });
    if (lobbyPresenceEvents.length > 30) lobbyPresenceEvents.length = 30;
  }
  function captureLobbyPresenceChanges(previous, next) {
    var before = lobbyPresenceMap(previous), after = lobbyPresenceMap(next);
    Object.keys(after).forEach(function (nick) {
      var current = after[nick], old = before[nick];
      if (!old) {
        addLobbyPresenceEvent("join", nick, lobbyPresenceLocation(current));
        return;
      }
      var oldLocation = lobbyPresenceLocation(old), currentLocation = lobbyPresenceLocation(current);
      if (oldLocation !== currentLocation) addLobbyPresenceEvent("move", nick, currentLocation);
      var oldSessions = Math.max(1, Math.floor(Number(old.presenceCount) || 0));
      var currentSessions = Math.max(1, Math.floor(Number(current.presenceCount) || 0));
      if (oldSessions !== currentSessions) {
        addLobbyPresenceEvent("session", nick, currentSessions + "개 연결");
      }
    });
    Object.keys(before).forEach(function (nick) {
      if (!after[nick]) addLobbyPresenceEvent("leave", nick, "접속 종료");
    });
  }
  function onRealtimeHeartbeat(event) {
    var detail = event && event.detail ? event.detail : window.DONGNE_REALTIME_HEALTH;
    if (!detail) return;
    realtimeHeartbeat = {
      status: String(detail.status || "unknown"),
      latency: Number.isFinite(Number(detail.latency)) ? Math.max(0, Math.round(Number(detail.latency))) : null,
      at: Math.max(0, Number(detail.at) || Date.now())
    };
    if (realtimeHeartbeat.status === "timeout" || realtimeHeartbeat.status === "disconnected" ||
        realtimeHeartbeat.status === "error") {
      lobbyPresenceStale = true;
      updateOnlineCounts();
      renderLobbyOnline();
    }
    renderPresenceMonitor();
  }
  function setLobbyConn(s) {
    var d = $("lobby-conn-dot");
    if (!d) return;
    d.className = "conn-dot " + s;
    d.title = s === "online" ? "실시간 연결됨" : s === "local" ? "로컬 모드" :
      s === "off" ? "실시간 연결 끊김" : "실시간 연결 중";
  }
  function onLobbyStatus(s) {
    lobbyConnectionStatus = s || "CONNECTING";
    if (s === "SUBSCRIBED") {
      setLobbyConn("online");
    } else if (s === "LOCAL") {
      lobbyPresenceStale = false;
      setLobbyConn("local");
    } else if (s === "CHANNEL_ERROR" || s === "TIMED_OUT" || s === "CLOSED") {
      lobbyPresenceStale = true;
      lobbyPresenceInitialized = false;
      setLobbyConn("off");
    } else {
      lobbyPresenceStale = true;
      lobbyPresenceInitialized = false;
      setLobbyConn("connecting");
    }
    updateOnlineCounts();
    renderLobbyOnline();
    renderPresenceMonitor();
  }
  function onLobbyReady() { Net.sendLobby({ t: "lobby_hello", nick: me.nick }); refreshScores(); restoreOwnedRoomLease(); }
  function onLobbyPresence(list, options) {
    if (options && options.event && options.event !== "sync") return;
    var next = list || [];
    updateNickColorMap(next);
    if (lobbyPresenceInitialized) captureLobbyPresenceChanges(lobbyRoster, next);
    else lobbyPresenceInitialized = true;
    lobbyRoster = next;
    lobbyPresenceLastSyncAt = Date.now();
    lobbyPresenceStale = false;
    updateOnlineCounts();
    renderLobbyOnline();
    renderPresenceMonitor();
  }
  function clubOnlineCount() { return lobbyMode ? lobbyRoster.length : 1; }
  function lobbyPeople() { return lobbyMode ? lobbyRoster.filter(function (m) { return !m.viewing; }) : [{ nick: me.nick, joinTs: 0 }]; }
  function updateOnlineCounts() {
    var total = clubOnlineCount();
    var ids = { "lobby-online-total": 1 };
    gameDefs().forEach(function (def) { if (def && def.onlineTotalId) ids[def.onlineTotalId] = 1; });
    Object.keys(ids).forEach(function (id) {
      var el = $(id); if (el) el.textContent = total;
    });
    var lc = $("lobby-online-count");
    if (lc) {
      if (lobbyMode && lobbyPresenceStale) {
        lc.textContent = total ? "온라인 " + total + "명 · 확인 중" : "접속자 확인 중";
      } else lc.textContent = "온라인 " + total + "명";
    }
    var ln = $("lobby-online-num"); if (ln) ln.textContent = lobbyPeople().length;
  }
  function renderLobbyOnline() {
    var box = $("lobby-online-list"); if (!box) return;
    var arr = lobbyMode ? lobbyRoster.slice() : [{ nick: me.nick, joinTs: 0 }];
    box.classList.toggle("is-stale", !!(lobbyMode && lobbyPresenceStale));
    if (!arr.length) {
      box.innerHTML = '<div class="online-empty">' +
        (lobbyPresenceStale ? "접속자를 확인하고 있어요." : "현재 접속자가 없어요.") + '</div>';
      return;
    }
    arr.sort(function (a, b) { return (a.joinTs || 0) - (b.joinTs || 0); });
    var html = lobbyMode && lobbyPresenceStale
      ? '<div class="online-sync-state">실시간 연결을 확인하고 있어요.</div>'
      : "";
    html += arr.map(function (m) {
      var meMark = (m.nick === me.nick) ? " (나)" : "";
      return '<div class="online-item"><span style="color:' + nickColor(m.nick) + '">' + esc(m.nick) + esc(meMark) + '</span></div>';
    }).join("");
    box.innerHTML = html;
  }
  function onLobbyMessage(msg) {
    if (!msg || !msg.t) return;
    if (msg.t === "scores") {
      scheduleScoresRefresh(msg.game);
      if (!$("rank-modal").classList.contains("hidden") && $("rank-detail").classList.contains("hidden")
          && rankSeasons.length && rankSeasonIdx === rankSeasons.length - 1) openRank(rankGame);
      return;
    }
    if (msg.t === "feedback_new" || msg.t === "feedback_updated") {
      if (me.isAdmin) {
        refreshFeedbackBadge();
        if (!$("feedback-modal").classList.contains("hidden")) loadFeedbackList();
      }
      return;
    }
    if (msg.t === "lobby_hello") { if (curRoomId && amHost) broadcastRoomOpen(); return; }
    if (msg.t === "room_open") {
      if (msg.room && msg.room.id) {
        if (!roomIsDiscoverable(msg.room.game)) {
          if (rooms[msg.room.id]) {
            delete rooms[msg.room.id];
            renderRoomList();
          }
          return;
        }
        msg.room.seen = Date.now();
        rooms[msg.room.id] = msg.room;
        renderRoomList();
      }
      return;
    }
    if (msg.t === "room_close") { if (rooms[msg.id]) { delete rooms[msg.id]; renderRoomList(); } return; }
  }
  function startRoomKeeper() {
    setInterval(function () {
      var now = Date.now(), changed = false;
      Object.keys(rooms).forEach(function (id) {
        if (id !== curRoomId && now - (rooms[id].seen || 0) > 15000) { delete rooms[id]; changed = true; }
      });
      if (changed) renderRoomList();
      if (curRoomId && amHost) broadcastRoomOpen();
    }, 5000);
  }
  function gameName(g) { return window.GameCatalog ? GameCatalog.name(g) : (g === "omok" ? "오목" : g === "alk_terr" ? "점령전" : "알까기"); }
  function roomSeatName(nick, room) {
    if (nick === AI_NICK) {
      var level = room && room.aiLevel;
      return level ? aiLevelName(level) : nick;
    }
    return nick;
  }
  function roomMetaObj() {
    var st, black, white, summary = null;
    if (isOmokFamily(curGame)) { st = G.over ? "끝" : G.started ? "게임중" : "대기중"; black = G.seats.black; white = G.seats.white; }
    else if (isAlkFamily(curGame)) { st = A.over ? "끝" : A.started ? "게임중" : "대기중"; black = A.seats.black; white = A.seats.white; }
    else {
      var ctrl = activeController(), meta = ctrl && ctrl.roomMeta ? ctrl.roomMeta() : null;
      st = meta && meta.status ? meta.status : "대기중";
      summary = meta && meta.summary ? meta.summary : null;
      black = null; white = null;
    }
    var aiLevel = (black === AI_NICK || white === AI_NICK) ? G.aiLevel : null;
    var shownBlack = (black === AI_NICK && aiLevel) ? aiLevelName(aiLevel) : black;
    var shownWhite = (white === AI_NICK && aiLevel) ? aiLevelName(aiLevel) : white;
    return { id: curRoomId, game: curRoomGame, name: curRoomTitle, host: me.nick, status: st, summary: summary, black: shownBlack || null, white: shownWhite || null, aiLevel: aiLevel, count: (netMode ? Math.max(displayRoster.length, roster.length, 1) : 1), ts: roomCreatedTs, buyIn: currentRoomHoldemBuyIn() };
  }
  function broadcastRoomOpen() {
    if (lobbyMode && roomIsDiscoverable(curRoomGame)) {
      Net.sendLobby({ t: "room_open", room: roomMetaObj() });
    }
  }
  function broadcastRoomClose(roomId, game) {
    if (lobbyMode && roomId && roomIsDiscoverable(game)) {
      Net.sendLobby({ t: "room_close", id: roomId });
    }
  }
  function deleteRoomChat(roomId) {
    if (!window.Db || !Db.deleteChatRoom || !roomId) return;
    Promise.resolve(Db.deleteChatRoom("r:" + roomId)).catch(function () {});
  }
  function renderRoomList() {
    var box = $("room-list"); if (!box) return;
    var list = Object.keys(rooms).map(function (k) { return rooms[k]; })
      .filter(function (r) {
        return roomIsDiscoverable(r.game) && canEnterGame(r.game) &&
          (roomFilter === "all" || r.game === roomFilter);
      })
      .sort(function (a, b) { return (a.ts || 0) - (b.ts || 0); });
    var expand = $("lobby-expand");
    $("lobby-rooms").hidden = !list.length;
    $("lobby-room-count").textContent = list.length;
    expand.hidden = list.length <= 2;
    if (expand.hidden) expand.setAttribute("aria-expanded", "false");
    var expanded = expand.getAttribute("aria-expanded") === "true";
    expand.textContent = expanded ? "접기" : "모두 보기";
    box.innerHTML = list.slice(0, expanded ? list.length : 2).map(function (r) {
      var limit = roomMemberLimit(r.game);
      var count = Math.max(0, Number(r.count) || 0) + (limit ? "/" + limit : "") + "명";
      var busy = r.status === "게임중";
      var seats = [roomSeatName(r.black, r), roomSeatName(r.white, r)].filter(Boolean);
      var info = r.summary || seats.join(" vs ") || r.host || "";
      return '<button type="button" class="dn-room" data-id="' + esc(r.id) + '">'
        + lobbyToy(r.game) + '<span class="dn-title"><strong>' + esc(r.name || "방") + '</strong>'
        + '<small>' + esc(gameName(r.game)) + ' · ' + count + ' · <b class="' + (busy ? 'busy' : '') + '">'
        + (busy ? "게임 중" : "대기 중") + '</b>' + (info ? ' · ' + esc(info) : '') + '</small></span>'
        + '<span class="dn-join' + (busy ? ' dn-watch' : '') + '">' + (busy ? "관전" : "입장") + '</span></button>';
    }).join("");
    renderRoomStrip();
  }
  function renderRoomStrip() {
    var strip = $(gameUi(activeFamily()).roomStripId);
    if (!strip || !curRoomId) return;
    var list = Object.keys(rooms).map(function (k) { return rooms[k]; }).filter(function (r) {
      return roomIsDiscoverable(r.game) && canEnterGame(r.game);
    });
    if (!list.some(function (r) { return r.id === curRoomId; })) {
      list.push({ id: curRoomId, game: curRoomGame, name: curRoomTitle, ts: roomCreatedTs });
    }
    list.sort(function (a, b) { return (a.ts || 0) - (b.ts || 0); });
    strip.innerHTML = list.map(function (r) {
      var cur = r.id === curRoomId;
      var gname = gameName(r.game);
      return '<button class="room-chip' + (cur ? ' current' : '') + '" data-id="' + esc(r.id) + '"' + (cur ? ' disabled' : '') + '>'
        + '<span class="rc-badge ' + r.game + '">' + gname + '</span>' + esc(r.name || "방") + '</button>';
    }).join("");
    var chips = strip.querySelectorAll(".room-chip:not(.current)");
    for (var i = 0; i < chips.length; i++) chips[i].addEventListener("click", function () { switchRoom(this.getAttribute("data-id")); });
  }
  function inActiveGame() {
    var so = netMode && isOmokFamily(curGame) && G.started && !G.over && (G.seats.black === me.nick || G.seats.white === me.nick);
    var sa = netMode && isAlkFamily(curGame) && A.started && !A.over && (A.seats.black === me.nick || A.seats.white === me.nick);
    var ctrl = activeController();
    return so || sa || !!(ctrl && ctrl.isBusy && ctrl.isBusy());
  }
  function switchRoom(id) {
    if (!id || id === curRoomId) return;
    var r = rooms[id]; if (!r) return;
    if (!roomHasSpace(r.id, r.game, true)) return;
    if (inActiveGame()) { toast("게임 중엔 다른 방으로 이동할 수 없어요"); return; }
    var wasAlone = !netMode || roster.length <= 1, wasHostHere = amHost, leavingId = curRoomId, leavingGame = curRoomGame;
    var leavingActivity = currentRoomActivity();
    if (wasHostHere && wasAlone) { broadcastRoomClose(leavingId, leavingGame); deleteRoomChat(leavingId); }
    if (enterRoom(r.id, r.game, r.name)) {
      releaseOwnedRoomLease(leavingId);
      logRoomLeave(leavingActivity);
    }
  }
  function vacateSeatIfActive() {
    var seatedOmok = netMode && isOmokFamily(curGame) && G.started && !G.over && (G.seats.black === me.nick || G.seats.white === me.nick);
    var seatedAlk = netMode && isAlkFamily(curGame) && A.started && !A.over && (A.seats.black === me.nick || A.seats.white === me.nick);
    if (seatedOmok) requestSeat(me.nick, "spec");
    if (seatedAlk) requestAlkSeat(me.nick, "spec");
    return seatedOmok || seatedAlk;
  }
  // ---------- 방 입장/나가기 ----------
  function resetRoomGameState() {
    cancelAiSearch();
    discardInstantReplay();
    clearAlkMapRoulette();
    G.board = Renju.emptyBoard(); G.turn = BLACK; G.lastMove = null; G.over = false; G.winner = 0; G.draw = false;
    G.seats = { black: null, white: null }; G.moveDeadline = null; G.rev = 0; G.gameSeq = 0; G.history = []; G.aiLevel = null;
    G.recorded = false; G.resultId = null; G.started = false; G.lastPlayers = null; G.resultAt = null; G.resultInfo = null; G.winChatText = null; G.winningLine = null; G.winRevealUntil = null; G.manualPaused = false; G.paused = false; G.pausedRemainMs = null;
    A.seats = { black: null, white: null }; A.turn = "b"; A.started = false; A.over = false; A.winner = null;
    A.seq = 0; A.gameSeq = 0; A.recorded = false; A.resultId = null; A.paused = false; A.winChatText = null;
    A.timerSec = 5; A.moveDeadline = null; A.pausedRemainMs = null;
    pendingAlkState = null;
    alkSolo = false; omokSolo = false; omokAI.on = false; aiPending = false;
    A.mode = "knockout"; A.remain = null; A.score = null; A.mapId = "base"; A.mapObjects = []; A.mapMode = "random";
    if (window.Alkkagi) { Alkkagi.setMode("knockout"); Alkkagi.setMapState("base", []); }
    winShownSeq = -1; liveSeq = -1; omokWinChatSeq = -1; alkWinChatSeq = -1; prevNicks = []; firstPresenceAt = 0; clearAwayRoster();
    seatSoundArmed = false; prevSeats = { black: null, white: null }; lastRoomSoundAt = 0;
    clearAllGrace(); clearAlkGrace();
    if (window.Alkkagi) Alkkagi.setStones(Alkkagi.layout());
  }

  function refreshAppShell() {
    if (window.AppShell && window.AppShell.refresh) {
      if (!window.AppShell.refresh()) toast("화면 구성 파일을 확인하지 못했어요. 잠시 후 다시 시도해 주세요.", 5000);
      return;
    }
    var now = Date.now(), last = 0, url = null;
    try {
      url = new URL(window.location.href);
      last = Number(url.searchParams.get("app_refresh")) || 0;
    } catch (e) {}
    try { last = Math.max(last, Number(sessionStorage.getItem(APP_REFRESH_KEY)) || 0); } catch (e) {}
    if (now - last < 15000) {
      toast("화면 구성 파일을 확인하지 못했어요. 잠시 후 다시 시도해 주세요.", 5000);
      return;
    }
    try { sessionStorage.setItem(APP_REFRESH_KEY, String(now)); } catch (e) {}
    toast("최신 게임 화면을 불러오는 중이에요", 1600);
    setTimeout(function () {
      try {
        url = url || new URL(window.location.href);
        url.searchParams.set("app_refresh", String(now));
        window.location.replace(url.toString());
      } catch (e) {
        window.location.reload();
      }
    }, 250);
  }

  function roomEntryTarget(game) {
    var def = gameDef(game), family = gameFamily(game);
    var ui = gameUi(family), ctrl = gameController(game);
    if (!def || !$("lobby") || !ui || !ui.screenId || !$(ui.screenId) || (def.controller && !ctrl)) {
      if (window.console && console.error) {
        console.error("Room entry dependencies are incomplete", {
          game: game,
          definition: !!def,
          lobby: !!$("lobby"),
          screen: !!(ui && ui.screenId && $(ui.screenId)),
          controller: !!ctrl
        });
      }
      refreshAppShell();
      return null;
    }
    return { family: family, ui: ui, controller: ctrl };
  }

  function rollbackRoomEntry(controller, error) {
    if (window.console && console.error) console.error("Room entry failed", error);
    releaseOwnedRoomLease(curRoomId);
    try { if (controller && controller.leave) controller.leave(); } catch (e) {}
    try { if (window.Net && Net.leaveRoom) Net.leaveRoom(); } catch (e) {}
    netMode = false; hostNick = null; hostSessionId = ""; amHost = false; wasHost = false; connected = false;
    roomHostEligible = true;
    curRoomId = null; curRoomGame = null; curGame = null; curRoomTitle = "";
    document.body.classList.remove("is-host"); document.body.classList.remove("is-player");
    try { stopHostTimer(); clearAllGrace(); clearAlkGrace(); clearAwayRoster(); } catch (e) {}
    try { hideGameScreens(); } catch (e) {}
    if ($("lobby")) $("lobby").classList.remove("hidden");
    try {
      if (lobbyMode) { Net.trackLobby(myMetaObj(null)); Net.resyncLobby(); }
    } catch (e) {}
    try { renderRoomList(); } catch (e) {}
    toast("방 화면을 여는 중 오류가 났어요. 다시 시도해 주세요.", 4500);
  }

  function enterRoom(roomId, game, title) {
    if (!canEnterGame(game)) {
      toast(game === "catchmind" ? "캐치마인드는 점검 중이라 이용할 수 없어요" : "아직 테스트 중인 게임이에요");
      return false;
    }
    if (!roomHasSpace(roomId, game, true)) return false;
    var target;
    try { target = roomEntryTarget(game); }
    catch (error) {
      if (window.console && console.error) console.error("Room entry preflight failed", error);
      refreshAppShell();
      return false;
    }
    if (!target) return false;
    try {
      var previousController = activeController();
      if (previousController && previousController.leave) previousController.leave();
      curRoomId = roomId; curRoomGame = game; curGame = target.family; curRoomTitle = title || roomId;
      if (rooms[roomId] && rooms[roomId].ts) roomCreatedTs = rooms[roomId].ts;
      hostNick = null; hostSessionId = ""; amHost = false; wasHost = false; document.body.classList.remove("is-host"); stopHostTimer();
      resetRoomGameState(); resetRoomChat();
      if (game === "alk_terr" && window.Alkkagi) { A.mode = "territory"; Alkkagi.setMode("territory"); Alkkagi.setStones([]); }
      roomHostEligible = true;
      myJoinTs = Date.now();
      netMode = Net.init(roomId, myMetaObj(null),
        { onReady: onNetReady, onMessage: onMessage, onPresence: onPresence, onStatus: onStatus });
      if (lobbyMode) Net.trackLobby(myMetaObj(lobbyViewingValue(roomId, game)));
      $("lobby").classList.add("hidden");
      hideGameScreens();
      if (isOmokFamily(curGame)) {
        $("game").classList.remove("hidden");
        if (!omokStarted) { omokStarted = true; startGameUI(); }
      } else if (isAlkFamily(curGame)) {
        $("alkgame").classList.remove("hidden");
        if (!alkStarted) alkStarted = true;
        alkStartView();
      } else {
        $(target.ui.screenId).classList.remove("hidden");
      }
      if (!netMode) { amHost = true; document.body.classList.add("is-host"); setConn("local"); }
      var ctrl = target.controller;
      if (ctrl && ctrl.enter) ctrl.enter(controllerApi());
      if (game === "catchmind") {
        loadCatchPersonalProfile(false).then(function () {
          if (curRoomId !== roomId || curRoomGame !== "catchmind") return;
          publishCatchPersonalState();
        });
      }
      renderPresenceUI(); renderRoomStrip();
      if (isOmokFamily(curGame)) { updateTurnUI(); render(); }
      else if (isAlkFamily(curGame)) renderAlkUI();
      else if (ctrl && ctrl.render) ctrl.render();
      return true;
    } catch (error) {
      rollbackRoomEntry(target.controller, error);
      return false;
    }
  }
  async function createRoom(game, name, options) {
    options = options || {};
    if (!canEnterGame(game)) {
      toast(game === "catchmind" ? "캐치마인드는 점검 중이라 이용할 수 없어요" : "아직 테스트 중인 게임이에요");
      return;
    }
    if (!canCreateGame(game)) {
      toast("이 방은 지금 만들 수 없어요");
      return;
    }
    if (roomLeaseRestorePending) { toast("새로고침 전 방을 확인하고 있어요"); return; }
    if (roomCreatePending) return;
    var id = "rm" + Date.now().toString(36) + "-" + Math.floor(Math.random() * 1e4).toString(36);
    var title = (name && name.trim()) || (me.nick + "님의 방");
    var lease = {
      roomId: id,
      roomName: title,
      game: game,
      buyIn: game === "holdem_ring"
        ? normalizeHoldemBuyIn(options.buyIn)
        : 0,
      token: roomLeaseToken()
    };
    if (!window.Db || !Db.claimRoomLease || !sessionAuthHash) {
      toast("방 소유권을 확인할 수 없어 잠시 후 다시 시도해주세요");
      return;
    }
    roomCreatePending = true;
    var claimed;
    try { claimed = await Db.claimRoomLease(roomLeaseAuth(), lease); }
    catch (e) { claimed = { ok: false, reason: "network" }; }
    roomCreatePending = false;
    if (!claimed || !claimed.ok) {
      if (claimed && claimed.reason === "already_owned") {
        toast("이 계정으로 이미 만든 방이 있어요 · " + (claimed.roomName || "기존 방"), 4500);
      } else if (claimed && claimed.reason === "forbidden") {
        toast("방 생성 권한을 확인하지 못했어요");
      } else if (claimed && claimed.reason === "wallet_insufficient") {
        toast("홀덤 자산이 선택한 바이인보다 부족해요");
        loadHoldemWallet(true);
      } else if (claimed && claimed.reason === "invalid_buy_in") {
        toast("현재 가능한 참가비용 범위로 다시 선택해주세요");
      } else toast("방 생성 확인에 실패했어요. 잠시 후 다시 시도해주세요");
      return;
    }
    if (game === "holdem_ring") {
      lease.buyIn = normalizeHoldemBuyIn(claimed.buyIn, lease.buyIn);
    }
    roomLease = lease;
    roomCreatedTs = Date.now();
    lease.createdTs = roomCreatedTs;
    storeRoomLease(lease);
    if (enterRoom(id, game, title)) {
      startRoomLeaseHeartbeat();
      recordActivity("room_create", { roomId: id, roomName: title, game: game });
    } else releaseOwnedRoomLease(id);
  }
  function requestLeaveRoom() {
    var ctrl = activeController();
    if (ctrl && ctrl.isBusy && ctrl.isBusy()) {
      if (ctrl.requestLeaveAfterHand) {
        if ($("leaveroom-text")) $("leaveroom-text").innerHTML = "현재 핸드가 진행 중이에요.<br>예약하면 핸드가 끝난 뒤 자동으로 나갑니다.";
        if ($("leaveroom-yes")) $("leaveroom-yes").textContent = "나가기 예약";
      } else {
        if ($("leaveroom-text")) $("leaveroom-text").innerHTML = gameName(curRoomGame) + "가 진행 중이에요.<br>나가면 이번 게임에 계속 참여할 수 없어요.";
        if ($("leaveroom-yes")) $("leaveroom-yes").textContent = "게임에서 나가기";
      }
      openModal("leaveroom-modal");
      return;
    }
    var inGame = (isOmokFamily(curGame) && G.started && !G.over && (G.seats.black === me.nick || G.seats.white === me.nick))
      || (isAlkFamily(curGame) && A.started && !A.over && (A.seats.black === me.nick || A.seats.white === me.nick));
    if (inGame) {
      if ($("leaveroom-text")) $("leaveroom-text").innerHTML = '게임 중이에요.<br><b class="red">기권</b>하고 나가시겠어요?';
      if ($("leaveroom-yes")) $("leaveroom-yes").textContent = "기권하고 나가기";
      openModal("leaveroom-modal"); return;
    }
    leaveRoomToLobby();
  }
  function leaveRoomToLobby() {
    discardInstantReplay();
    var leavingActivity = currentRoomActivity();
    logRoomLeave(leavingActivity);
    var leavingController = activeController();
    if (leavingController && leavingController.leave) leavingController.leave();
    var forfeited = vacateSeatIfActive();
    var wasAlone = !netMode || roster.length <= 1, wasHostHere = amHost, leavingId = curRoomId, leavingGame = curRoomGame;
    releaseOwnedRoomLease(leavingId);
    var delay = forfeited ? 220 : 0;
    setTimeout(function () {
      if (netMode && leavingId) Net.send({ t: "room_leave", nick: me.nick });
      setTimeout(function () {
        if (wasHostHere && wasAlone) { broadcastRoomClose(leavingId, leavingGame); deleteRoomChat(leavingId); }
        Net.leaveRoom(); netMode = false; hostNick = null; hostSessionId = ""; amHost = false; wasHost = false;
        roomHostEligible = true;
        document.body.classList.remove("is-host"); document.body.classList.remove("is-player");
        stopHostTimer(); clearAllGrace(); clearAlkGrace(); clearAwayRoster();
        curRoomId = null; curGame = null;
        if (lobbyMode) { Net.trackLobby(myMetaObj(null)); Net.resyncLobby(); }
        hideGameScreens();
        $("lobby").classList.remove("hidden");
        renderRoomList();
        if (Date.now() - dailyFetchedAt > 30000) refreshDailyBoards();
      }, netMode ? 120 : 0);
    }, delay);
  }

  // ---------- 알까기 대전 ----------
  var alkRouletteTimers = [];
  var alkRouletteRunning = false;
  function clearAlkMapRoulette() {
    while (alkRouletteTimers.length) clearTimeout(alkRouletteTimers.pop());
    alkRouletteRunning = false;
    var overlay = $("alk-map-roulette");
    if (overlay) { overlay.classList.add("hidden"); overlay.classList.remove("final"); }
  }
  function alkMapHash(seed) {
    var text = String(seed == null ? Date.now() : seed), hash = 2166136261;
    for (var i = 0; i < text.length; i++) { hash ^= text.charCodeAt(i); hash = Math.imul(hash, 16777619); }
    return hash >>> 0;
  }
  function chooseRandomAlkMap(seed) {
    var maps = window.AlkkagiMaps ? AlkkagiMaps.all() : [];
    if (!maps.length) return "base";
    var candidates = maps.filter(function (map) { return map.id !== A.mapId; });
    if (!candidates.length) candidates = maps;
    return candidates[alkMapHash(seed) % candidates.length].id;
  }
  function drawAlkRouletteMap(map, seed) {
    var canvas = $("alk-roulette-canvas");
    if (!canvas || !map || !window.AlkkagiMaps) return;
    var objects = AlkkagiMaps.createObjects(map.id, seed);
    var context = AlkkagiMaps.prepareCanvas(canvas, 170, 220);
    AlkkagiMaps.draw(context, 170, 220, map.id, objects);
    if ($("alk-roulette-name")) $("alk-roulette-name").textContent = map.name;
    if ($("alk-roulette-desc")) $("alk-roulette-desc").textContent = map.desc;
  }
  function showAlkMapRoulette(chosenId, seed, onDone) {
    clearAlkMapRoulette();
    var overlay = $("alk-map-roulette");
    var maps = window.AlkkagiMaps ? AlkkagiMaps.all() : [];
    if (!overlay || !maps.length) { if (onDone) onDone(); return; }
    var chosen = AlkkagiMaps.get(chosenId);
    var hash = alkMapHash(seed), order = [];
    for (var i = 0; i < 11; i++) order.push(maps[(hash + i * 5 + i * i) % maps.length]);
    order.push(chosen);
    var intervals = [0, 65, 70, 78, 90, 108, 132, 165, 210, 270, 350, 440];
    var elapsed = 0;
    alkRouletteRunning = true;
    overlay.classList.remove("hidden");
    overlay.classList.remove("final");
    order.forEach(function (map, index) {
      elapsed += intervals[index];
      alkRouletteTimers.push(setTimeout(function () {
        playAlkRouletteTick();
        drawAlkRouletteMap(map, seed + ":" + index);
        if (index === order.length - 1) overlay.classList.add("final");
      }, elapsed));
    });
    alkRouletteTimers.push(setTimeout(function () {
      overlay.classList.add("hidden");
      overlay.classList.remove("final");
      alkRouletteRunning = false;
      alkRouletteTimers = [];
      if (onDone) onDone();
    }, elapsed + 620));
  }
  function prepareAlkMapForGame(prefix, onReady) {
    var seed = prefix + ":" + (A.gameSeq + 1) + ":" + Date.now();
    if (A.mapMode !== "random") {
      applyAlkMapSelection(A.mapId || "base", seed);
      onReady();
      return;
    }
    var chosenId = chooseRandomAlkMap(seed);
    if ($("alk-map-modal")) $("alk-map-modal").classList.add("hidden");
    if (netMode) Net.send({ t: "alk_roulette", by: me.nick, mapId: chosenId, seed: seed });
    showAlkMapRoulette(chosenId, seed, function () {
      applyAlkMapSelection(chosenId, seed);
      onReady();
    });
  }
  function syncAlkMapPreviewUI() {
    if (!window.Alkkagi || !window.AlkkagiMaps) return;
    var map = AlkkagiMaps.get(Alkkagi.getMap());
    var randomMode = A.mapMode === "random";
    var randomButton = $("alk-map-random-btn");
    if (randomButton) {
      randomButton.classList.toggle("active", randomMode);
      randomButton.setAttribute("aria-pressed", randomMode ? "true" : "false");
    }
    var cards = document.querySelectorAll("#alk-map-grid .alk-map-card");
    for (var i = 0; i < cards.length; i++) {
      var active = !randomMode && cards[i].getAttribute("data-map") === map.id;
      cards[i].classList.toggle("active", active);
      cards[i].setAttribute("aria-pressed", active ? "true" : "false");
    }
  }
  function applyAlkMapSelection(id, seed, objects) {
    if (!window.Alkkagi || !window.AlkkagiMaps) return;
    if (objects) Alkkagi.setMapState(id, objects);
    else Alkkagi.setMap(id, seed);
    A.mapId = Alkkagi.getMap();
    A.mapObjects = Alkkagi.getMapObjects();
    syncAlkMapPreviewUI();
  }
  function hostAlkMapSelection(by, id) {
    if (netMode && !amHost) return;
    if (A.started && !A.over) { if (by === me.nick) toast("대국 중에는 맵을 바꿀 수 없어요"); return; }
    var allowed = !netMode || by === A.seats.black || by === A.seats.white || by === ADMIN;
    if (!allowed || !window.AlkkagiMaps || !AlkkagiMaps.has(id)) return;
    A.mapMode = "fixed";
    applyAlkMapSelection(id, A.gameSeq + ":" + A.seq + ":" + Date.now());
    A.seq++;
    broadcastAlk();
    renderAlkUI();
  }
  function requestAlkMapSelection(id) {
    var previewMode = document.body.classList.contains("alk-map-preview-mode");
    if (previewMode) {
      A.mapMode = "fixed";
      applyAlkMapSelection(id, "preview:" + Date.now());
      Alkkagi.setStones(Alkkagi.layout());
      A.turn = "b"; A.started = true; A.over = false; A.winner = null; A.seq++;
      Alkkagi.setMeta(A.turn, A.seats, true, false, null);
      renderAlkUI();
      return;
    }
    if (!netMode) { hostAlkMapSelection(me.nick, id); return; }
    if (A.started && !A.over) { toast("대국 중에는 맵을 바꿀 수 없어요"); return; }
    if (amHost) hostAlkMapSelection(me.nick, id);
    else Net.send({ t: "alk_map", by: me.nick, mapId: id });
  }
  function hostAlkMapMode(by, mode) {
    if (netMode && !amHost) return;
    if (A.started && !A.over) { if (by === me.nick) toast("대국 중에는 맵 설정을 바꿀 수 없어요"); return; }
    var allowed = !netMode || by === A.seats.black || by === A.seats.white || by === ADMIN;
    if (!allowed || mode !== "random") return;
    A.mapMode = "random";
    A.seq++;
    broadcastAlk();
    syncAlkMapPreviewUI();
    renderAlkUI();
  }
  function requestAlkRandomMode() {
    var previewMode = document.body.classList.contains("alk-map-preview-mode");
    if (previewMode) {
      A.mapMode = "random";
      var seed = "preview-random:" + Date.now();
      var chosenId = chooseRandomAlkMap(seed);
      $("alk-map-modal").classList.add("hidden");
      showAlkMapRoulette(chosenId, seed, function () {
        applyAlkMapSelection(chosenId, seed);
        Alkkagi.setStones(Alkkagi.layout());
        A.turn = "b"; A.started = true; A.over = false; A.winner = null; A.seq++;
        Alkkagi.setMeta(A.turn, A.seats, true, false, null);
        renderAlkUI();
      });
      syncAlkMapPreviewUI();
      return;
    }
    if (!netMode) { hostAlkMapMode(me.nick, "random"); return; }
    if (A.started && !A.over) { toast("대국 중에는 맵 설정을 바꿀 수 없어요"); return; }
    if (amHost) hostAlkMapMode(me.nick, "random");
    else Net.send({ t: "alk_map_mode", by: me.nick, mode: "random" });
  }
  function onRemoteAlkRoulette(msg) {
    if (!msg || msg.by === me.nick || !window.AlkkagiMaps || !AlkkagiMaps.has(msg.mapId)) return;
    A.mapMode = "random";
    if ($("alk-map-modal")) $("alk-map-modal").classList.add("hidden");
    showAlkMapRoulette(msg.mapId, msg.seed || ("remote:" + Date.now()), null);
    syncAlkMapPreviewUI();
  }
  function renderAlkMapGallery() {
    var box = $("alk-map-grid");
    if (!box || !window.AlkkagiMaps) return;
    AlkkagiMaps.preload(renderAlkMapGallery);
    box.innerHTML = "";
    AlkkagiMaps.all().forEach(function (map) {
      var card = document.createElement("button");
      card.type = "button";
      card.className = "alk-map-card";
      card.setAttribute("data-map", map.id);
      card.setAttribute("aria-label", map.name + " 미리보기");
      var preview = document.createElement("canvas");
      var previewContext = AlkkagiMaps.prepareCanvas(preview, 170, 220);
      AlkkagiMaps.draw(previewContext, 170, 220, map.id);
      var copy = document.createElement("span");
      copy.className = "alk-map-card-copy";
      var strong = document.createElement("strong");
      strong.textContent = map.name;
      var small = document.createElement("small");
      small.textContent = map.desc;
      copy.appendChild(strong); copy.appendChild(small);
      card.appendChild(preview); card.appendChild(copy);
      card.addEventListener("click", function () {
        requestAlkMapSelection(map.id);
      });
      box.appendChild(card);
    });
    syncAlkMapPreviewUI();
  }
  var alkMapStartAction = null;
  function setAlkMapDialogStartMode(starting) {
    var modal = $("alk-map-modal");
    if (!modal) return;
    modal.classList.toggle("start-selecting", !!starting);
    if ($("alk-map-dialog-title")) $("alk-map-dialog-title").textContent = starting ? "시작할 맵 선택" : "맵 디자인 미리보기";
    if ($("alk-map-dialog-intro")) $("alk-map-dialog-intro").textContent = starting
      ? "원하는 맵을 고른 뒤 아래 버튼을 누르면 해당 맵으로 시작합니다."
      : "맵을 누르면 실제 판에 바로 적용됩니다. 미리보기에서는 돌을 직접 튕겨 맵 효과를 시험할 수 있습니다.";
    if ($("alk-map-dialog-action")) $("alk-map-dialog-action").textContent = starting ? "선택한 맵으로 시작" : "선택한 맵 보기";
  }
  function openAlkMapGallery() {
    alkMapStartAction = null;
    setAlkMapDialogStartMode(false);
    renderAlkMapGallery();
    openModal("alk-map-modal");
  }
  function runAlkStartAction(action) {
    if (action === "solo") {
      if (curRoomGame === "alk_terr") startTerritorySolo();
      else startAlkSolo();
    } else {
      requestAlkBegin();
    }
  }
  function startAlkWithRandomMap() {
    var actions = $("alk-start-actions");
    if (!actions || !actions.dataset.act) return;
    requestAlkRandomMode();
    runAlkStartAction(actions.dataset.act);
  }
  function openAlkMapStartPicker() {
    var actions = $("alk-start-actions");
    if (!actions || !actions.dataset.act) return;
    alkMapStartAction = actions.dataset.act;
    setAlkMapDialogStartMode(true);
    renderAlkMapGallery();
    openModal("alk-map-modal");
  }
  function confirmAlkMapStart() {
    var action = alkMapStartAction;
    $("alk-map-modal").classList.add("hidden");
    if (!action) {
      setAlkMapDialogStartMode(false);
      return;
    }
    if (A.mapMode !== "fixed") requestAlkMapSelection(A.mapId || "base");
    alkMapStartAction = null;
    setAlkMapDialogStartMode(false);
    runAlkStartAction(action);
  }
  var catchPreviewPhases = [
    "waiting", "countdown", "drawing", "guessing", "solved", "paused",
    "reveal-success", "reveal-timeout", "finished", "level-plates",
    "mvp-vote", "xp-result", "xp-mvp", "xp-levelup"
  ];
  var catchPreviewBound = false;
  function catchPreviewPeople() {
    return [
      { nick: me.nick, isAdmin: true, joinTs: 1 },
      { nick: "민서", isAdmin: false, joinTs: 2 },
      { nick: "서준", isAdmin: false, joinTs: 3 },
      { nick: "지우", isAdmin: false, joinTs: 4 },
      { nick: "도윤", isAdmin: false, joinTs: 5 },
      { nick: "하린", isAdmin: false, joinTs: 6 },
      { nick: "유진", isAdmin: false, joinTs: 7 },
      { nick: "현우", isAdmin: false, joinTs: 8 },
      { nick: "수빈", isAdmin: false, joinTs: 9 },
      { nick: "소연", isAdmin: false, joinTs: 10 }
    ];
  }
  function requestedCatchPreviewPhase() {
    try {
      var params = new URLSearchParams(window.location.search);
      if (!params.has("catch-preview")) return null;
      return window.CatchMind && CatchMind.normalizePreviewPhase
        ? CatchMind.normalizePreviewPhase(params.get("catch-preview"))
        : "waiting";
    } catch (e) {
      return null;
    }
  }
  function updateCatchPreviewUrl(phase, viewport) {
    try {
      var url = new URL(window.location.href);
      url.searchParams.set("catch-preview", phase);
      if (viewport === "mobile") url.searchParams.set("catch-viewport", "mobile");
      else url.searchParams.delete("catch-viewport");
      if (window.history && window.history.replaceState) window.history.replaceState(null, "", url.toString());
    } catch (e) {}
  }
  function setCatchPreviewViewport(viewport, updateUrl) {
    viewport = viewport === "mobile" ? "mobile" : "desktop";
    document.body.classList.toggle("catch-preview-mobile", viewport === "mobile");
    var buttons = document.querySelectorAll("[data-catch-preview-viewport]");
    for (var i = 0; i < buttons.length; i++) {
      var active = buttons[i].getAttribute("data-catch-preview-viewport") === viewport;
      buttons[i].classList.toggle("active", active);
      buttons[i].setAttribute("aria-pressed", active ? "true" : "false");
    }
    if (updateUrl) {
      var select = $("catch-preview-phase");
      updateCatchPreviewUrl(select ? select.value : "waiting", viewport);
    }
  }
  function showCatchPreviewPhase(phase, updateUrl) {
    if (!window.CatchMind || !CatchMind.setPreviewPhase) return;
    phase = CatchMind.setPreviewPhase(phase) || "waiting";
    var select = $("catch-preview-phase");
    if (select) select.value = phase;
    if (updateUrl) {
      updateCatchPreviewUrl(phase, document.body.classList.contains("catch-preview-mobile") ? "mobile" : "desktop");
    }
    window.scrollTo(0, 0);
  }
  function stepCatchPreview(direction) {
    var select = $("catch-preview-phase");
    var current = select ? catchPreviewPhases.indexOf(select.value) : 0;
    if (current < 0) current = 0;
    current = (current + direction + catchPreviewPhases.length) % catchPreviewPhases.length;
    showCatchPreviewPhase(catchPreviewPhases[current], true);
  }
  function exitCatchPreview() {
    try {
      var url = new URL(window.location.href);
      url.searchParams.delete("catch-preview");
      url.searchParams.delete("catch-viewport");
      if (window.history && window.history.replaceState) window.history.replaceState(null, "", url.toString());
      if (window.CatchMind && CatchMind.leave) CatchMind.leave();
      $("catch-preview-toolbar").classList.add("hidden");
      document.body.classList.remove("catch-preview-mode", "catch-preview-mobile", "is-host");
      curGame = null;
      curRoomGame = null;
      curRoomTitle = "";
      hostNick = null;
      hostSessionId = "";
      amHost = false;
      showLobby();
    } catch (e) {
      window.location.reload();
    }
  }
  function bindCatchPreviewToolbar() {
    if (catchPreviewBound) return;
    catchPreviewBound = true;
    $("catch-preview-prev").addEventListener("click", function () { stepCatchPreview(-1); });
    $("catch-preview-next").addEventListener("click", function () { stepCatchPreview(1); });
    $("catch-preview-phase").addEventListener("change", function () { showCatchPreviewPhase(this.value, true); });
    $("catch-preview-skins").addEventListener("click", openCatchBoardFramePicker);
    $("catch-preview-exit").addEventListener("click", exitCatchPreview);
    var viewportButtons = document.querySelectorAll("[data-catch-preview-viewport]");
    for (var i = 0; i < viewportButtons.length; i++) viewportButtons[i].addEventListener("click", function () {
      setCatchPreviewViewport(this.getAttribute("data-catch-preview-viewport"), true);
    });
  }
  function startCatchmindUiPreview() {
    var phase = requestedCatchPreviewPhase();
    if (!phase || !isGunaAdmin() || !window.CatchMind || !CatchMind.enterPreview || !$("catchgame")) return false;
    curGame = "catchmind";
    curRoomGame = "catchmind";
    curRoomTitle = "캐치마인드 UI 점검";
    netMode = false;
    amHost = true;
    hostNick = me.nick;
    hostSessionId = currentClientSessionId();
    $("entry").classList.add("hidden");
    $("lobby").classList.add("hidden");
    hideGameScreens();
    $("catchgame").classList.remove("hidden");
    $("catch-preview-toolbar").classList.remove("hidden");
    document.body.classList.add("catch-preview-mode", "is-host");
    var previewApi = {
      me: function () { return { nick: me.nick, isAdmin: me.isAdmin }; },
      roster: function () { return catchPreviewPeople(); },
      isHost: function () { return true; },
      host: function () { return me.nick; },
      isNet: function () { return false; },
      setHostEligible: function () {},
      send: function () {},
      sendWithResult: function () { return Promise.resolve({ ok: true, status: "preview" }); },
      sendHostInput: function () { return false; },
      sendHostInputWithResult: function () { return Promise.resolve({ ok: false, status: "preview" }); },
      syncHostInputs: function () {},
      sendChat: function () { toast("UI 점검 모드에서는 채팅을 보내지 않아요"); return false; },
      relayChat: function () {},
      showChat: function () {},
      toast: toast,
      openPlayers: function () { renderPlayersList(); openModal("players-modal"); },
      openMenu: openMenu,
      openBoardFramePicker: openCatchBoardFramePicker,
      getBoardFrameId: function () { return catchSelectedBoardFrameId; },
      showBoardFrame: showCatchBoardFrame,
      openRules: function () { showRules("catchmind"); },
      leaveRoom: exitCatchPreview,
      roomChanged: function () {},
      galleryAuth: function () { return { nick: me.nick, hash: sessionAuthHash }; },
      saveDrawing: function () { return Promise.resolve({ ok: false, reason: "preview" }); },
      loadGallery: function (mode, offset, limit, drawer, includeDrawers) {
        if (!window.Db || !Db.getCatchmindGallery) return Promise.resolve({ ok: false, reason: "unavailable", rows: [] });
        return Promise.resolve(Db.getCatchmindGallery({ nick: me.nick, hash: sessionAuthHash }, mode, offset, limit, drawer, includeDrawers));
      },
      toggleGalleryFavorite: function (drawingId, favorite) {
        return Promise.resolve({ ok: false, reason: "preview" });
      }
    };
    CatchMind.enterPreview(previewApi, phase);
    bindCatchPreviewToolbar();
    var viewport = "desktop";
    try {
      viewport = new URLSearchParams(window.location.search).get("catch-viewport") === "mobile" ? "mobile" : "desktop";
    } catch (e) {}
    setCatchPreviewViewport(viewport, false);
    $("catch-preview-phase").value = phase;
    return true;
  }

  var relayPreviewPhases = ["waiting", "prompt", "drawing", "caption", "result"];
  var relayPreviewBound = false;
  function relayPreviewPeople() {
    return [
      { nick: me.nick, isAdmin: true, joinTs: 1 },
      { nick: "민서", isAdmin: false, joinTs: 2 },
      { nick: "서준", isAdmin: false, joinTs: 3 },
      { nick: "지우", isAdmin: false, joinTs: 4 },
      { nick: "도윤", isAdmin: false, joinTs: 5 }
    ];
  }
  function requestedRelayPreviewPhase() {
    try {
      var params = new URLSearchParams(window.location.search);
      if (!params.has("relay-preview")) return null;
      return window.RelayDrawing && RelayDrawing.normalizePreviewPhase
        ? RelayDrawing.normalizePreviewPhase(params.get("relay-preview"))
        : "waiting";
    } catch (e) {
      return null;
    }
  }
  function updateRelayPreviewUrl(phase, viewport) {
    try {
      var url = new URL(window.location.href);
      url.searchParams.set("relay-preview", phase);
      if (viewport === "mobile") url.searchParams.set("relay-viewport", "mobile");
      else url.searchParams.delete("relay-viewport");
      if (window.history && window.history.replaceState) window.history.replaceState(null, "", url.toString());
    } catch (e) {}
  }
  function setRelayPreviewViewport(viewport, updateUrl) {
    viewport = viewport === "mobile" ? "mobile" : "desktop";
    document.body.classList.toggle("relay-preview-mobile", viewport === "mobile");
    var buttons = document.querySelectorAll("[data-relay-preview-viewport]");
    for (var i = 0; i < buttons.length; i++) {
      var active = buttons[i].getAttribute("data-relay-preview-viewport") === viewport;
      buttons[i].classList.toggle("active", active);
      buttons[i].setAttribute("aria-pressed", active ? "true" : "false");
    }
    if (updateUrl) {
      var select = $("relay-preview-phase");
      updateRelayPreviewUrl(select ? select.value : "waiting", viewport);
    }
  }
  function showRelayPreviewPhase(phase, updateUrl) {
    if (!window.RelayDrawing || !RelayDrawing.setPreviewPhase) return;
    phase = RelayDrawing.setPreviewPhase(phase) || "waiting";
    var select = $("relay-preview-phase");
    if (select) select.value = phase;
    if (updateUrl) {
      updateRelayPreviewUrl(phase, document.body.classList.contains("relay-preview-mobile") ? "mobile" : "desktop");
    }
    window.scrollTo(0, 0);
  }
  function stepRelayPreview(direction) {
    var select = $("relay-preview-phase");
    var current = select ? relayPreviewPhases.indexOf(select.value) : 0;
    if (current < 0) current = 0;
    current = (current + direction + relayPreviewPhases.length) % relayPreviewPhases.length;
    showRelayPreviewPhase(relayPreviewPhases[current], true);
  }
  function exitRelayPreview() {
    try {
      var url = new URL(window.location.href);
      url.searchParams.delete("relay-preview");
      url.searchParams.delete("relay-viewport");
      if (window.history && window.history.replaceState) window.history.replaceState(null, "", url.toString());
      if (window.RelayDrawing && RelayDrawing.leave) RelayDrawing.leave();
      $("relay-preview-toolbar").classList.add("hidden");
      document.body.classList.remove("relay-preview-mode", "relay-preview-mobile", "is-host");
      curGame = null;
      curRoomGame = null;
      curRoomTitle = "";
      hostNick = null;
      hostSessionId = "";
      amHost = false;
      showLobby();
    } catch (e) {
      window.location.reload();
    }
  }
  function bindRelayPreviewToolbar() {
    if (relayPreviewBound) return;
    relayPreviewBound = true;
    $("relay-preview-prev").addEventListener("click", function () { stepRelayPreview(-1); });
    $("relay-preview-next").addEventListener("click", function () { stepRelayPreview(1); });
    $("relay-preview-phase").addEventListener("change", function () { showRelayPreviewPhase(this.value, true); });
    $("relay-preview-exit").addEventListener("click", exitRelayPreview);
    var viewportButtons = document.querySelectorAll("[data-relay-preview-viewport]");
    for (var i = 0; i < viewportButtons.length; i++) viewportButtons[i].addEventListener("click", function () {
      setRelayPreviewViewport(this.getAttribute("data-relay-preview-viewport"), true);
    });
  }
  function startRelayUiPreview() {
    var phase = requestedRelayPreviewPhase();
    if (!phase || !isGunaAdmin() || !window.RelayDrawing || !RelayDrawing.enterPreview || !$("relaygame")) return false;
    curGame = "relay";
    curRoomGame = "relay";
    curRoomTitle = "이어그리기 UI 점검";
    netMode = false;
    amHost = true;
    hostNick = me.nick;
    hostSessionId = currentClientSessionId();
    $("entry").classList.add("hidden");
    $("lobby").classList.add("hidden");
    hideGameScreens();
    $("relaygame").classList.remove("hidden");
    $("relay-preview-toolbar").classList.remove("hidden");
    document.body.classList.add("relay-preview-mode", "is-host");
    var previewApi = {
      me: function () { return { nick: me.nick, isAdmin: me.isAdmin }; },
      roster: function () { return relayPreviewPeople(); },
      isHost: function () { return true; },
      host: function () { return me.nick; },
      isNet: function () { return false; },
      setHostEligible: function () {},
      send: function () {},
      sendChat: function () { toast("UI 점검 모드에서는 채팅을 보내지 않아요"); return false; },
      playWarning: function () {},
      toast: toast,
      openPlayers: function () { renderPlayersList(); openModal("players-modal"); },
      openMenu: openMenu,
      openRules: function () { showRules("relay"); },
      leaveRoom: exitRelayPreview,
      roomChanged: function () {}
    };
    RelayDrawing.enterPreview(previewApi, phase);
    bindRelayPreviewToolbar();
    var viewport = "desktop";
    try {
      viewport = new URLSearchParams(window.location.search).get("relay-viewport") === "mobile" ? "mobile" : "desktop";
    } catch (e) {}
    setRelayPreviewViewport(viewport, false);
    $("relay-preview-phase").value = phase;
    return true;
  }
  function startLocalAlkMapPreview() {
    var host = window.location.hostname;
    if (host !== "127.0.0.1" && host !== "localhost") return false;
    var params = new URLSearchParams(window.location.search);
    if (params.get("preview") !== "alk-maps") return false;
    me.nick = "맵 미리보기";
    curGame = "alk"; curRoomGame = "alk"; curRoomTitle = "맵 디자인 미리보기";
    netMode = false; amHost = false;
    resetRoomGameState();
    alkSolo = true;
    A.seats = { black: me.nick, white: me.nick };
    A.started = true; A.over = false; A.winner = null;
    $("entry").classList.add("hidden");
    $("lobby").classList.add("hidden");
    hideGameScreens();
    $("alkgame").classList.remove("hidden");
    document.body.classList.add("alk-map-preview-mode");
    alkStartView();
    renderAlkMapGallery();
    openModal("alk-map-modal");
    return true;
  }
  function alkStartView() {
    if (!window.Alkkagi) return;
    if (!alkInited) { alkInited = true; Alkkagi.init({ onFlick: onAlkFlick, canFlick: alkCanFlick, onHit: playHit, onPlace: onAlkPlace }); }
    if (A.mode !== "territory" && !Alkkagi.getStones().length) Alkkagi.setStones(Alkkagi.layout());
    Alkkagi.setMeta(A.turn, A.seats, A.started, A.over, A.winner);
    startDisplayTimer();
    if (amHost || !netMode) startHostTimer();
    syncAlkMapPreviewUI();
    renderAlkUI();
  }
  var alkSolo = false;
  var alkWinSeq = -1;
  function alkCanFlick() {
    if (!A.started || A.over || A.paused || alkRouletteRunning || Alkkagi.isMoving()) return { ok: false };
    if (alkSolo) return { ok: true, color: A.turn };
    var col = A.seats.black === me.nick ? "b" : A.seats.white === me.nick ? "w" : null;
    if (!col || col !== A.turn) return { ok: false };
    return { ok: true, color: col };
  }
  function startAlkSolo() {
    if (netMode && roster.length > 1) { toast("혼자 연습은 방에 나 혼자 있을 때만 돼요"); return; }
    if (alkRouletteRunning) return;
    prepareAlkMapForGame("solo", finishStartAlkSolo);
  }
  function finishStartAlkSolo() {
    alkSolo = true;
    A.mode = "knockout"; A.remain = null; A.score = null;
    A.seats = { black: me.nick, white: me.nick };
    if (window.Alkkagi) Alkkagi.setMode("knockout");
    Alkkagi.setStones(Alkkagi.layout());
    clearAlkGrace();
    A.turn = "b"; A.started = true; A.over = false; A.winner = null; A.recorded = true; A.paused = false; A.winChatText = null;
    A.moveDeadline = A.timerSec ? Date.now() + A.timerSec * 1000 : null; A.pausedRemainMs = null;
    A.gameSeq++; A.seq++;
    Alkkagi.setMeta("b", A.seats, true, false, null);
    broadcastAlk(); renderAlkUI();
    toast("혼자 연습 — 흑·백 번갈아 튕겨보세요");
  }
  function territoryScoreOf(stones) {
    var sc = { b: 0, w: 0 };
    stones.forEach(function (s) { if (s.alive) { var p = Alkkagi.ringPoints(s.x, s.y); if (s.c === "b") sc.b += p; else sc.w += p; } });
    return sc;
  }
  function startTerritorySolo() {
    if (netMode && roster.length > 1) { toast("점령전 연습은 방에 나 혼자 있을 때만 돼요"); return; }
    if (alkRouletteRunning) return;
    prepareAlkMapForGame("territory-solo", finishStartTerritorySolo);
  }
  function finishStartTerritorySolo() {
    alkSolo = true;
    A.mode = "territory"; A.remain = { b: 6, w: 6 }; A.score = { b: 0, w: 0 };
    A.seats = { black: me.nick, white: me.nick };
    clearAlkGrace();
    A.turn = "b"; A.started = true; A.over = false; A.winner = null; A.recorded = true; A.paused = false; A.winChatText = null;
    A.moveDeadline = A.timerSec ? Date.now() + A.timerSec * 1000 : null; A.pausedRemainMs = null;
    A.gameSeq++; A.seq++;
    Alkkagi.setMode("territory"); Alkkagi.setStones([]); Alkkagi.spawnActive("b");
    Alkkagi.setMeta("b", A.seats, true, false, null);
    broadcastAlk(); renderAlkUI();
    toast("점령전 연습 — 과녁 중심에 가깝게! 흑·백 6개씩");
  }
  function alkSnapshot() {
    return {
      seats: A.seats, turn: A.turn, started: A.started, over: A.over, winner: A.winner,
      winChatText: A.winChatText, paused: A.paused, seq: A.seq, gameSeq: A.gameSeq, resultId: A.resultId,
      timerSec: A.timerSec, moveDeadline: A.moveDeadline,
      moveRemainMs: A.moveDeadline ? Math.max(0, A.moveDeadline - Date.now()) : null,
      pausedRemainMs: A.pausedRemainMs,
      mode: A.mode, remain: A.remain, score: A.score,
      mapId: A.mapId || "base", mapObjects: Alkkagi.getMapObjects(), mapMode: A.mapMode === "fixed" ? "fixed" : "random",
      stones: Alkkagi.getStones()
    };
  }
  function broadcastAlk() { if (netMode) Net.send({ t: "alk_state", state: alkSnapshot() }); }
  var pendingAlkState = null;
  function applyAlkState(s) {
    if (!s || (typeof s.seq === "number" && s.seq < A.seq)) return;
    if (window.Alkkagi && Alkkagi.isMoving()) {
      if (!pendingAlkState || (Number(s.seq) || 0) >= (Number(pendingAlkState.seq) || 0)) pendingAlkState = s;
      return;
    }
    A.seats = s.seats || { black: null, white: null }; A.turn = s.turn || "b";
    A.started = !!s.started; A.over = !!s.over; A.winner = s.winner || null; A.winChatText = s.winChatText || null; A.paused = !!s.paused;
    A.seq = s.seq || 0; A.gameSeq = s.gameSeq || 0;
    if (A.resultId !== s.resultId) A.recorded = false;
    A.resultId = typeof s.resultId === "string" ? s.resultId : null;
    A.timerSec = [0, 5, 10, 20, 30].indexOf(Number(s.timerSec)) >= 0 ? Number(s.timerSec) : 5;
    A.moveDeadline = typeof s.moveRemainMs === "number" ? Date.now() + s.moveRemainMs : (s.moveDeadline || null);
    A.pausedRemainMs = typeof s.pausedRemainMs === "number" ? s.pausedRemainMs : null;
    A.mode = s.mode || "knockout"; A.remain = s.remain || null; A.score = s.score || null;
    A.mapId = s.mapId || "base"; A.mapObjects = s.mapObjects || []; A.mapMode = s.mapMode === "fixed" ? "fixed" : "random";
    if (window.Alkkagi) {
      Alkkagi.setMode(A.mode);
      Alkkagi.setMapState(A.mapId, A.mapObjects);
      Alkkagi.setStones(s.stones || []);
      Alkkagi.setMeta(A.turn, A.seats, A.started, A.over, A.winner);
    }
    if (A.started && !A.over && !A.paused && A.timerSec && !A.moveDeadline) {
      A.moveDeadline = Date.now() + A.timerSec * 1000;
    }
    syncTimerChips();
    renderAlkUI();
    updateAlkTimerUI();
  }
  function requestAlkSeat(nick, seat) { if (!netMode) { hostAlkSeat(nick, nick, seat); return; } Net.send({ t: "alk_seat", by: me.nick, nick: nick, seat: seat }); }
  function hostAlkSeat(by, nick, seat) {
    if (netMode && !amHost) return;
    var isAdmin = (by === ADMIN), self = (by === nick);
    if (!isAdmin && !self) return;
    if (seat === "black" || seat === "white") { var occ = A.seats[seat]; if (occ && occ !== nick && !isAdmin) return; }
    var oldSeats = { black: A.seats.black, white: A.seats.white };
    if (A.seats.black === nick) A.seats.black = null;
    if (A.seats.white === nick) A.seats.white = null;
    if (seat === "black") A.seats.black = nick; else if (seat === "white") A.seats.white = nick;
    if (A.started && !A.over && (!A.seats.black || !A.seats.white)) {
      var wonColor = A.seats.black ? "b" : (A.seats.white ? "w" : null);
      if (self && wonColor && oldSeats.black && oldSeats.white && oldSeats.black !== oldSeats.white) {
        A.over = true; A.started = false; A.winner = wonColor; A.moveDeadline = null; A.pausedRemainMs = null;
        if (window.Db && !alkSolo) queueRecordedGame((A.mode === "territory") ? "alk_terr" : "alk", A, oldSeats, wonColor === "b" ? "black" : "white");
        var wn = wonColor === "b" ? oldSeats.black : oldSeats.white, ln = wonColor === "b" ? oldSeats.white : oldSeats.black;
        Net.send({ t: "chat", nick: "__sys", text: ln + "님이 나가서 " + wn + "님 승리 (기권)" });
        setTimeout(refreshScores, 800);
      } else { A.started = false; A.over = false; A.winner = null; A.moveDeadline = null; A.pausedRemainMs = null; }
    }
    A.seq++;
    Alkkagi.setMeta(A.turn, A.seats, A.started, A.over, A.winner);
    broadcastAlk(); renderAlkUI();
  }
  function onAlkChipTap(seat) {
    var mine = (A.seats[seat] === me.nick);
    if (mine && A.started && !A.over && netMode) { if (!confirm("대국 중 자리에서 나가면 패배로 처리돼요. 나가시겠어요?")) return; }
    requestAlkSeat(me.nick, mine ? "spec" : seat);
  }
  function requestAlkBegin() {
    if (!netMode) { alkBegin(me.nick); return; }
    if (sendBeginRequest("alk")) return;
    Net.send({ t: "alk_begin", by: me.nick });
  }
  function alkBegin(by) {
    if (netMode && !amHost) return;
    if (!(A.seats.black && A.seats.white)) { if (by === me.nick) toast("흑·백 두 자리가 다 차야 시작해요"); return; }
    if (netMode && by !== A.seats.black && by !== A.seats.white && by !== ADMIN) return;
    if (alkRouletteRunning) return;
    prepareAlkMapForGame("match", function () { finishAlkBegin(by); });
  }
  function finishAlkBegin(by) {
    var rematch = A.over;
    alkSolo = false;
    if (curRoomGame === "alk_terr" && rematch && A.seats.black !== A.seats.white) {
      var swap = A.seats.black; A.seats.black = A.seats.white; A.seats.white = swap;
    }
    if (curRoomGame === "alk_terr") {
      A.mode = "territory"; A.remain = { b: 6, w: 6 }; A.score = { b: 0, w: 0 };
      Alkkagi.setMode("territory"); Alkkagi.setStones([]); Alkkagi.spawnActive("b");
    } else {
      A.mode = "knockout"; A.remain = null; A.score = null;
      Alkkagi.setMode("knockout"); Alkkagi.setStones(Alkkagi.layout());
    }
    clearAlkGrace();
    A.turn = "b"; A.started = true; A.over = false; A.winner = null; A.winChatText = null; A.recorded = false; A.resultId = window.Db && Db.createGameResultId ? Db.createGameResultId() : null; A.paused = false;
    A.moveDeadline = A.timerSec ? Date.now() + A.timerSec * 1000 : null; A.pausedRemainMs = null; A.gameSeq++; A.seq++;
    beginReqCtx = null; $("begin-modal").classList.add("hidden");
    Alkkagi.setMeta("b", A.seats, true, false, null);
    broadcastAlk(); renderAlkUI();
  }
  function onAlkPlace(x) {
    if (!netMode || A.mode !== "territory") return;
    Net.send({ t: "alk_place", nick: me.nick, x: x });
  }
  function onAlkFlick(idx, vx, vy) {
    if (!A.started || A.over) return;
    var px = null;
    if (A.mode === "territory") { var s0 = Alkkagi.getStones()[idx]; if (s0) px = s0.x; }
    if (!netMode) { hostAlkFlick(me.nick, idx, vx, vy, px); return; }
    Net.send({ t: "alk_flick", nick: me.nick, idx: idx, vx: vx, vy: vy, px: px });
  }
  function hostAlkFlick(nick, idx, vx, vy, px) {
    if (netMode && !amHost) return;
    if (!A.started || A.over || Alkkagi.isMoving()) return;
    if (A.timerSec && A.moveDeadline && Date.now() >= A.moveDeadline) { hostAlkTimeout(); return; }
    var seatNick = A.turn === "b" ? A.seats.black : A.seats.white;
    if (seatNick !== nick) return;
    if (A.mode === "territory" && px != null) Alkkagi.placeActive(px);
    var st = Alkkagi.getStones()[idx];
    if (!st || !st.alive || st.c !== A.turn) return;
    A.moveDeadline = null;
    var sim = Alkkagi.simulate(idx, vx, vy);
    var fin;
    if (A.mode === "territory") {
      if (st.active !== true) return;
      var played = sim.stones.map(function (s) { return { x: s.x, y: s.y, c: s.c, alive: s.alive, active: false }; });
      var newRemain = { b: A.remain.b, w: A.remain.w };
      newRemain[A.turn]--;
      var tover = (newRemain.b === 0 && newRemain.w === 0);
      var sc = territoryScoreOf(played);
      var nextTerritoryObjects = tover ? sim.mapObjects : Alkkagi.advanceMapTurn((A.seq + 1) + ":" + A.turn, sim.mapObjects);
      fin = {
        territory: true, stones: played,
        turn: tover ? A.turn : (A.turn === "b" ? "w" : "b"),
        over: tover, winner: tover ? (sc.b + TERR_KOMI > sc.w ? "b" : "w") : null,
        remain: newRemain, score: sc, mapId: A.mapId, mapObjects: nextTerritoryObjects, seq: ++A.seq
      };
    } else {
      var over = (sim.bAlive === 0 || sim.wAlive === 0);
      var nextMapObjects = over ? sim.mapObjects : Alkkagi.advanceMapTurn((A.seq + 1) + ":" + A.turn, sim.mapObjects);
      fin = {
        stones: sim.stones,
        turn: over ? A.turn : (A.turn === "b" ? "w" : "b"),
        over: over, winner: over ? (sim.bAlive > 0 ? "b" : sim.wAlive > 0 ? "w" : "draw") : null,
        mapId: A.mapId, mapObjects: nextMapObjects, seq: ++A.seq
      };
    }
    if (fin.over && fin.winner && fin.winner !== "draw") fin.winChatText = alkWinChatText(fin.winner);
    if (netMode) Net.send({ t: "alk_move", idx: idx, vx: vx, vy: vy, fin: fin });
    else onAlkMove(idx, vx, vy, fin);
  }
  var alkMoveQueue = [];
  function onAlkMove(idx, vx, vy, fin) {
    if (window.Alkkagi && Alkkagi.isMoving()) { alkMoveQueue.push([idx, vx, vy, fin]); return; }
    A.moveDeadline = null;
    updateAlkTimerUI();
    Alkkagi.runFlick(idx, vx, vy, function () {
      if (fin) {
        A.turn = fin.turn; A.over = fin.over; A.winner = fin.winner; A.winChatText = fin.winChatText || null; A.started = !fin.over;
        A.moveDeadline = (!fin.over && A.timerSec) ? Date.now() + A.timerSec * 1000 : null;
        if (fin.seq) A.seq = Math.max(A.seq, fin.seq);
        A.mapId = fin.mapId || A.mapId || "base"; A.mapObjects = fin.mapObjects || A.mapObjects || [];
        Alkkagi.setMapState(A.mapId, A.mapObjects);
        Alkkagi.setStones(fin.stones);
        if (fin.territory) {
          A.remain = fin.remain; A.score = fin.score;
          if (!fin.over) Alkkagi.spawnActive(fin.turn);
        }
        Alkkagi.setMeta(A.turn, A.seats, A.started, A.over, A.winner);
        if (fin.over && (amHost || !netMode) && !alkSolo) recordAlkResult();
        if (fin.over) setTimeout(refreshScores, 800);
      }
      renderAlkUI();
      updateAlkTimerUI();
      if (pendingAlkState) {
        var queuedState = pendingAlkState; pendingAlkState = null;
        applyAlkState(queuedState);
      }
      if (alkMoveQueue.length) { var n = alkMoveQueue.shift(); onAlkMove(n[0], n[1], n[2], n[3]); }
    });
  }
  function recordAlkResult() {
    if (A.recorded) return;
    if (!netMode || !amHost) return;
    var b = A.seats.black, w = A.seats.white;
    if (!b || !w || b === w || !A.over || !A.winner) return;
    var winner = A.winner === "draw" ? "draw" : (A.winner === "b" ? "black" : "white");
    var gameType = (A.mode === "territory") ? "alk_terr" : "alk";
    queueRecordedGame(gameType, A, { black: b, white: w }, winner);
  }
  function clearAlkGrace() { ["black", "white"].forEach(function (c) { if (alkGrace[c]) { clearTimeout(alkGrace[c].id); alkGrace[c] = null; } }); }
  function hostReconcileAlkSeats() {
    if (!amHost) return;
    var active = A.started && !A.over;
    var changed = false;
    ["black", "white"].forEach(function (col) {
      var occ = A.seats[col];
      var missing = occ && !rosterHas(occ);
      if (missing && active) {
        if (!alkGrace[col]) alkGrace[col] = { nick: occ, id: setTimeout(function () { onAlkGraceExpire(col); }, GRACE_MS) };
      } else {
        if (alkGrace[col]) { clearTimeout(alkGrace[col].id); alkGrace[col] = null; }
        if (missing && !active) { A.seats[col] = null; changed = true; }
      }
    });
    var shouldPause = !!(alkGrace.black || alkGrace.white);
    if (shouldPause !== A.paused) {
      if (shouldPause) {
        A.pausedRemainMs = A.moveDeadline ? Math.max(0, A.moveDeadline - Date.now()) : null;
        A.moveDeadline = null;
      } else {
        A.moveDeadline = A.timerSec && A.started && !A.over
          ? Date.now() + (A.pausedRemainMs != null ? A.pausedRemainMs : A.timerSec * 1000)
          : null;
        A.pausedRemainMs = null;
      }
      A.paused = shouldPause; changed = true;
    }
    if (changed) { A.seq++; if (window.Alkkagi) Alkkagi.setMeta(A.turn, A.seats, A.started, A.over, A.winner); broadcastAlk(); }
    renderAlkUI();
  }
  function onAlkGraceExpire(col) {
    if (!amHost) { alkGrace[col] = null; return; }
    var wasPaused = A.paused;
    alkGrace[col] = null;
    if (A.seats[col] && !rosterHas(A.seats[col])) {
      A.seats[col] = null; A.started = false; A.over = false; A.winner = null;
      A.moveDeadline = null; A.pausedRemainMs = null;
    }
    A.paused = !!(alkGrace.black || alkGrace.white);
    if (wasPaused && !A.paused && A.started && !A.over) {
      A.moveDeadline = A.timerSec
        ? Date.now() + (A.pausedRemainMs != null ? A.pausedRemainMs : A.timerSec * 1000)
        : null;
      A.pausedRemainMs = null;
    }
    A.seq++;
    if (window.Alkkagi) Alkkagi.setMeta(A.turn, A.seats, A.started, A.over, A.winner);
    broadcastAlk(); renderAlkUI();
  }
  function renderAlkUI() {
    if (!$("alk-cntB")) return;
    var nb = $("alk-name-black"), nw = $("alk-name-white");
    var scKey = (curRoomGame === "alk_terr") ? "alk_terr" : "alk";
    if (nb) nb.innerHTML = chipNameHtml(A.seats.black, scKey);
    if (nw) nw.innerHTML = chipNameHtml(A.seats.white, scKey);
    var terr = (A.mode === "territory");
    if (window.Alkkagi) Alkkagi.setKomi(terr ? TERR_KOMI : 0);
    if (terr && A.remain) { $("alk-cntB").textContent = A.remain.b; $("alk-cntW").textContent = A.remain.w; }
    else { $("alk-cntB").textContent = window.Alkkagi ? Alkkagi.aliveCount("b") : 5; $("alk-cntW").textContent = window.Alkkagi ? Alkkagi.aliveCount("w") : 5; }
    $("alk-chipB").classList.toggle("active", A.turn === "b" && A.started && !A.over);
    $("alk-chipW").classList.toggle("active", A.turn === "w" && A.started && !A.over);
    var startActions = $("alk-start-actions"), sb = $("alk-swap-btn");
    var alkSeatedMe = (!netMode || A.seats.black === me.nick || A.seats.white === me.nick || me.isAdmin);
    var alkISit = (A.seats.black === me.nick || A.seats.white === me.nick);
    var alkBoth = A.seats.black && A.seats.white;
    var alkCanSwap = !!(netMode && !A.started && !A.over && alkBoth && alkISit);
    if (startActions) {
      if (!A.started && !A.over && alkBoth && alkSeatedMe) { startActions.dataset.act = "begin"; startActions.classList.remove("hidden"); }
      else if (!A.started && !A.over && alkISit && !alkBoth) { startActions.dataset.act = "solo"; startActions.classList.remove("hidden"); }
      else { startActions.dataset.act = ""; startActions.classList.add("hidden"); }
    }
    if (sb) sb.classList.toggle("hidden", !alkCanSwap);
    var sc = terr ? (A.score || { b: 0, w: 0 }) : null;
    var wf = $("alk-win");
    if (wf) {
      if (A.over) {
        var awn = A.winner === "b" ? A.seats.black : A.seats.white;
        $("alk-wintext").textContent = terr ? terrResultPlain(sc) : (A.winner === "draw" ? "무승부!" : (awn ? awn + "님 승리!" : (A.winner === "b" ? "흑" : "백") + " 승리!"));
        showWinChatOnce("alk", A.gameSeq, A.winChatText);
        wf.classList.remove("hidden");
        if (alkWinSeq !== A.gameSeq) { alkWinSeq = A.gameSeq; if (A.winner && A.winner !== "draw") playSample(winBuffer); }
      } else { wf.classList.add("hidden"); alkWinSeq = -1; alkWinChatSeq = -1; }
    }
  }
  function terrResultPlain(sc) {
    var wn = A.winner === "b" ? A.seats.black : A.seats.white;
    var head = wn ? (wn + "님 승리!") : ((A.winner === "b" ? "흑" : "백") + " 승리!");
    return head + " (흑 " + sc.b + "+" + TERR_KOMI + " : 백 " + sc.w + ")";
  }

  function startGameUI() {
    liveSeq = -1;
    seatSoundArmed = false; prevSeats = { black: null, white: null }; lastRoomSoundAt = 0;
    oldestChatTs = null; loadingOlder = false; noMoreChat = false;
    layoutBoard();
    if (!netMode) {
      amHost = true;
      document.body.classList.add("is-host");
      G.seats.black = me.nick; G.seats.white = me.nick;
      beginGame(me.nick);
    }
    startDisplayTimer();
    render();
    updateTurnUI();
  }

  function onStatus(s) {
    if (s === "SUBSCRIBED") { connected = true; setConn("online"); }
    else if (s === "LOCAL") setConn("local");
    else if (s === "CHANNEL_ERROR" || s === "TIMED_OUT" || s === "CLOSED") { connected = false; setConn("off"); }
    else setConn("connecting");
    var ctrl = activeController();
    if (ctrl && ctrl.onConnection) {
      if (s === "SUBSCRIBED" || s === "LOCAL") ctrl.onConnection(true, s);
      else if (s === "CHANNEL_ERROR" || s === "TIMED_OUT" || s === "CLOSED") ctrl.onConnection(false, s);
    }
  }
  function setConn(s) {
    var d = $("conn-dot"); if (!d) return;
    d.className = "conn-dot " + s;
    d.title = s === "online" ? "실시간 연결됨" : s === "local" ? "혼자 연습" : s === "off" ? "연결 끊김" : "연결 중…";
  }
  function onNetReady() {
    var ctrl = activeController();
    if (ctrl && ctrl.onReady) ctrl.onReady();
    else Net.send({ t: "hello", nick: me.nick });
    loadChatHistory(); refreshScores();
  }
  function roomName() { return (window.OMOK_CONFIG && window.OMOK_CONFIG.ROOM) || "main"; }
  function loadChatHistory() {
    if (!window.Db || !curRoomId) return;
    var g = activeFamily();
    var panel = gameUi(g).chatLogId;
    var requestedRoom = chatRoomOf(curGame);
    var requestedGeneration = chatLoadGeneration;
    if (!panel && g === "holdem") {
      Db.getChatHistory(requestedRoom, 200).then(function (msgs) {
        if (requestedGeneration !== chatLoadGeneration ||
            requestedRoom !== chatRoomOf(curGame) ||
            g !== activeFamily()) return;
        if (msgs.length) oldestChatTs = msgs[0].created_at;
        if (msgs.length < 200) noMoreChat = true;
        var histCount = {};
        var merged = [];
        msgs.forEach(function (m) {
          merged.push({ game: "holdem", who: m.nick, text: m.text });
          var k = m.nick + "\u0001" + m.text;
          histCount[k] = (histCount[k] || 0) + 1;
        });
        sessionChat.forEach(function (sc) {
          if (sc.game !== "holdem") return;
          var k = sc.who + "\u0001" + sc.text;
          if (histCount[k] > 0) { histCount[k]--; return; }
          merged.push(sc);
        });
        sessionChat = sessionChat.filter(function (sc) {
          return sc.game !== "holdem";
        }).concat(merged);
        renderHoldemChatHistory();
      }).catch(function () {
        renderHoldemChatHistory();
      });
      return;
    }
    Db.getChatHistory(requestedRoom, 200).then(function (msgs) {
      if (requestedGeneration !== chatLoadGeneration ||
          requestedRoom !== chatRoomOf(curGame) ||
          g !== activeFamily()) return;
      if (msgs.length) oldestChatTs = msgs[0].created_at;
      if (msgs.length < 200) noMoreChat = true;
      if (!panel) return;
      var log = $(panel); if (!log) return;
      log.innerHTML = "";
      var histCount = {};
      msgs.forEach(function (m) {
        log.appendChild(makeChatLine(m.nick, m.text));
        var k = m.nick + "" + m.text; histCount[k] = (histCount[k] || 0) + 1;
      });
      sessionChat.forEach(function (sc) {
        if (sc.game !== g) return;
        var k = sc.who + "" + sc.text;
        if (histCount[k] > 0) { histCount[k]--; return; }
        log.appendChild(makeChatLine(sc.who, sc.text));
      });
      log.scrollTop = log.scrollHeight;
    });
  }
  function resetRoomChat() {
    chatLoadGeneration += 1;
    var seen = {};
    (window.GameCatalog ? GameCatalog.families() : ["omok", "alk"]).forEach(function (family) {
      var id = gameUi(family).chatLogId;
      if (!id || seen[id]) return;
      seen[id] = true;
      var log = $(id); if (log) log.innerHTML = "";
    });
    ["holdem-chat-overlay", "holdem-chat-history"].forEach(function (id) {
      var surface = $(id);
      if (surface) surface.innerHTML = "";
    });
    oldestChatTs = null; loadingOlder = false; noMoreChat = false;
    sessionChat = [];
  }
  function loadOlderChat() {
    if (loadingOlder || noMoreChat || !oldestChatTs || !window.Db) return;
    loadingOlder = true;
    var log = $(gameUi(activeFamily()).chatLogId); if (!log) { loadingOlder = false; return; }
    Db.getChatHistoryBefore(chatRoomOf(curGame), oldestChatTs, 100).then(function (older) {
      if (!older.length) { noMoreChat = true; loadingOlder = false; return; }
      if (older.length < 100) noMoreChat = true;
      var prevH = log.scrollHeight, prevTop = log.scrollTop;
      var frag = document.createDocumentFragment();
      older.forEach(function (m) { frag.appendChild(makeChatLine(m.nick, m.text)); });
      log.insertBefore(frag, log.firstChild);
      oldestChatTs = older[0].created_at;
      log.scrollTop = prevTop + (log.scrollHeight - prevH);
      loadingOlder = false;
    }).catch(function () { loadingOlder = false; });
  }

  // ---------- 방장 선출 ----------
  function memberCanHost(member) {
    if (!member || member.hostEligible === false) return false;
    var ctrl = activeController();
    return !(ctrl && ctrl.canHost && !ctrl.canHost(member.nick));
  }
  function electHostMember(list) {
    if (!list.length) return null;
    var eligible = list.filter(memberCanHost);
    var pool = (eligible.length ? eligible : list).slice().sort(function (a, b) {
      if (a.joinTs !== b.joinTs) return a.joinTs - b.joinTs;
      if (a.nick !== b.nick) return a.nick < b.nick ? -1 : 1;
      return String(a.clientSessionId || "").localeCompare(String(b.clientSessionId || ""));
    });
    return pool[0];
  }
  function electHost(list) {
    var member = electHostMember(list);
    return member ? member.nick : null;
  }

  function announceRoomLeave(nick) {
    if (!nick || !firstPresenceAt || Date.now() - firstPresenceAt <= 1500) return;
    playRoomLeave();
    addSysBoth(nick + "님이 나갔어요");
  }
  function findDisplayMember(nick) {
    for (var i = 0; i < displayRoster.length; i++) if (displayRoster[i].nick === nick) return displayRoster[i];
    for (var j = 0; j < roster.length; j++) if (roster[j].nick === nick) return roster[j];
    return null;
  }
  function pruneExplicitLeaves() {
    var now = Date.now();
    Object.keys(explicitLeaves).forEach(function (nick) {
      if (explicitLeaves[nick] <= now) delete explicitLeaves[nick];
    });
  }
  function buildDisplayRoster() {
    pruneExplicitLeaves();
    var seen = {}, out = [];
    roster.forEach(function (m) {
      if (!m || !m.nick || explicitLeaves[m.nick]) return;
      seen[m.nick] = true;
      out.push(m);
    });
    Object.keys(awayMembers).forEach(function (nick) {
      if (seen[nick] || explicitLeaves[nick]) return;
      out.push(awayMembers[nick]);
    });
    displayRoster = out;
  }
  function clearAwayRoster() {
    Object.keys(awayTimers).forEach(function (nick) { clearTimeout(awayTimers[nick]); });
    displayRoster = []; awayMembers = {}; awayTimers = {}; explicitLeaves = {};
  }
  function expireAway(nick) {
    if (!awayMembers[nick] || rosterHas(nick)) return;
    clearTimeout(awayTimers[nick]); delete awayTimers[nick]; delete awayMembers[nick];
    buildDisplayRoster();
    announceRoomLeave(nick);
    renderPresenceUI();
    var ctrl = activeController();
    if (ctrl && ctrl.onPresence) ctrl.onPresence(displayRoster.slice(), { expiredNick: nick });
    renderPlayersList();
    if (amHost && curRoomId) broadcastRoomOpen();
  }
  function markAway(nick) {
    if (!nick || explicitLeaves[nick] || awayMembers[nick]) return;
    var meta = findDisplayMember(nick) || { nick: nick, joinTs: Date.now() };
    awayMembers[nick] = Object.assign({}, meta, { away: true, awayUntil: Date.now() + GRACE_MS });
    awayTimers[nick] = setTimeout(function () { expireAway(nick); }, GRACE_MS);
  }
  function completeExplicitLeave(nick) {
    if (!nick) return;
    var stillConnected = null;
    for (var i = 0; i < roster.length; i++) {
      if (roster[i] && roster[i].nick === nick) { stillConnected = roster[i]; break; }
    }
    if (stillConnected && Number(stillConnected.presenceCount) > 1) {
      delete explicitLeaves[nick];
      if (awayTimers[nick]) { clearTimeout(awayTimers[nick]); delete awayTimers[nick]; }
      delete awayMembers[nick];
      buildDisplayRoster();
      renderPresenceUI();
      renderPlayersList();
      return;
    }
    var wasShown = !!findDisplayMember(nick);
    explicitLeaves[nick] = Date.now() + 5000;
    if (awayTimers[nick]) { clearTimeout(awayTimers[nick]); delete awayTimers[nick]; }
    delete awayMembers[nick];
    buildDisplayRoster();
    if (wasShown) announceRoomLeave(nick);
    renderPresenceUI();
    renderPlayersList();
    if (amHost && curRoomId) broadcastRoomOpen();
  }
  function noteActiveRoomSpeaker(nick) {
    if (!nick || nick === "__sys" || nick === me.nick) return;
    delete explicitLeaves[nick];
    if (awayTimers[nick]) { clearTimeout(awayTimers[nick]); delete awayTimers[nick]; }
    delete awayMembers[nick];
    if (!rosterHas(nick)) {
      awayMembers[nick] = { nick: nick, joinTs: Date.now(), away: false, inferredFromActivity: true };
      awayTimers[nick] = setTimeout(function () { expireAway(nick); }, GRACE_MS);
    }
    buildDisplayRoster();
    renderPresenceUI();
    renderPlayersList();
  }

  function onPresence(list) {
    pruneExplicitLeaves();
    var shownBefore = {};
    displayRoster.forEach(function (m) { if (m && m.nick) shownBefore[m.nick] = true; });
    Object.keys(awayMembers).forEach(function (nick) { shownBefore[nick] = true; });
    updateNickColorMap(list);
    roster = (list || []).filter(function (m) { return m && m.nick && !explicitLeaves[m.nick]; });
    var nicks = roster.map(function (m) { return m.nick; });
    if (!firstPresenceAt) firstPresenceAt = Date.now();
    if (Date.now() - firstPresenceAt > 1500) {
      var joined = nicks.filter(function (n) { return !shownBefore[n]; });
      var left = prevNicks.filter(function (n) { return nicks.indexOf(n) < 0; });
      if (joined.length) playRoomEnter();
      joined.forEach(function (n) { addSysBoth(n + "님이 입장했어요"); });
      left.forEach(markAway);
    }
    nicks.forEach(function (n) {
      if (awayTimers[n]) { clearTimeout(awayTimers[n]); delete awayTimers[n]; }
      delete awayMembers[n];
    });
    buildDisplayRoster();
    prevNicks = nicks;
    var electedHost = electHostMember(roster);
    hostNick = electedHost ? electedHost.nick : null;
    hostSessionId = electedHost ? String(electedHost.clientSessionId || "").slice(0, 96) : "";
    amHost = !!electedHost && (hostSessionId
      ? hostSessionId === currentClientSessionId()
      : hostNick === me.nick && Number(electedHost.presenceCount || 1) <= 1);
    var becameHost = amHost && !wasHost;
    wasHost = amHost;
    document.body.classList.toggle("is-host", amHost);
    var ctrl = activeController();
    if (amHost) {
      if (isOmokFamily(curGame)) {
        if (becameHost && G.started && !G.over && !G.paused && G.timerSec &&
            (!G.moveDeadline || G.moveDeadline <= Date.now())) {
          G.moveDeadline = Date.now() + G.timerSec * 1000;
          G.rev++;
        }
        hostReconcileSeats();
        startHostTimer();
      } else if (isAlkFamily(curGame)) {
        var recoveredAlkTimer = false;
        if (becameHost && A.started && !A.over && !A.paused && A.timerSec &&
            (!A.moveDeadline || A.moveDeadline <= Date.now())) {
          A.moveDeadline = Date.now() + A.timerSec * 1000;
          A.seq++;
          recoveredAlkTimer = true;
        }
        hostReconcileAlkSeats();
        if (recoveredAlkTimer) broadcastAlk();
        startHostTimer();
      } else {
        stopHostTimer();
      }
    } else {
      clearAllGrace();
      clearAlkGrace();
      stopHostTimer();
    }
    if (ctrl && ctrl.onPresence) ctrl.onPresence(displayRoster.slice(), { becameHost: becameHost });
    renderPlayersList();
    if (isOmokFamily(curGame)) { updateTurnUI(); render(); updateCenterButton(); }
    else if (isAlkFamily(curGame)) renderAlkUI();
    else if (ctrl && ctrl.render) ctrl.render();
    if (amHost && curRoomId) broadcastRoomOpen();
  }
  function rosterHas(nick) {
    if (nick === AI_NICK && (G.seats.black === AI_NICK || G.seats.white === AI_NICK)) return true;
    return roster.some(function (m) { return m.nick === nick; });
  }

  function clearAllGrace() {
    ["black", "white"].forEach(function (col) {
      if (graceTimers[col]) { clearTimeout(graceTimers[col].id); graceTimers[col] = null; }
    });
  }
  function hostReconcileSeats() {
    if (!amHost) return;
    var activeGame = G.started && !G.over;
    ["black", "white"].forEach(function (col) {
      var occ = G.seats[col];
      var missing = occ && !rosterHas(occ);
      if (missing && activeGame) {
        if (!graceTimers[col]) {
          graceTimers[col] = { nick: occ, id: setTimeout(function () { onGraceExpire(col); }, GRACE_MS) };
          Net.send({ t: "chat", nick: "__sys", text: occ + "님 연결이 끊겼어요 — 재접속을 기다려요" });
        }
      } else if (graceTimers[col]) {
        var backNick = graceTimers[col].nick;
        clearTimeout(graceTimers[col].id); graceTimers[col] = null;
        if (!missing) Net.send({ t: "chat", nick: "__sys", text: backNick + "님이 재접속했어요 — 대국을 이어가요" });
      }
    });
    if (!activeGame) {
      var oldSeats = { black: G.seats.black, white: G.seats.white };
      if (G.seats.black && !rosterHas(G.seats.black)) G.seats.black = null;
      if (G.seats.white && !rosterHas(G.seats.white)) G.seats.white = null;
      if (G.seats.black !== oldSeats.black || G.seats.white !== oldSeats.white) {
        applyPause(); hostAfterSeatChange(oldSeats, "leave"); return;
      }
    }
    applyPause();
    broadcastState();
    renderPlayersList(); updateTurnUI(); render(); updateCenterButton();
  }
  function applyPause() {
    var shouldPause = (G.manualPaused || !!(graceTimers.black || graceTimers.white)) && G.started && !G.over;
    if (shouldPause && !G.paused) {
      G.pausedRemainMs = G.moveDeadline ? Math.max(0, G.moveDeadline - Date.now()) : null;
      G.moveDeadline = null;
      G.paused = true;
      G.rev++;
    } else if (!shouldPause && G.paused) {
      G.paused = false;
      G.moveDeadline = (G.pausedRemainMs != null) ? (Date.now() + G.pausedRemainMs)
                       : (G.timerSec ? Date.now() + G.timerSec * 1000 : null);
      G.pausedRemainMs = null;
      G.rev++;
    }
    syncPauseButton();
  }
  function onGraceExpire(col) {
    if (!amHost) { graceTimers[col] = null; return; }
    graceTimers[col] = null;
    if (!(G.started && !G.over)) { applyPause(); broadcastState(); return; }
    if (G.seats[col] && !rosterHas(G.seats[col])) {
      var other = col === "black" ? "white" : "black";
      var otherGone = G.seats[other] && !rosterHas(G.seats[other]);
      clearAllGrace();
      var oldSeats = { black: G.seats.black, white: G.seats.white };
      G.seats[col] = null;
      if (otherGone) G.seats[other] = null;
      G.manualPaused = false; G.paused = false; G.pausedRemainMs = null;
      hostAfterSeatChange(oldSeats, "leave");
    } else {
      applyPause(); broadcastState();
    }
  }

  // ---------- 메시지 ----------
  function onMessage(msg, transport) {
    if (!msg || !msg.t) return;
    var ctrl = activeController();
    if (ctrl && ctrl.onMessage && ctrl.onMessage(msg, transport)) return;
    switch (msg.t) {
      case "state": applyState(msg.state); break;
      case "hello":
        if (msg.nick !== me.nick) {
          if (amHost || G.rev > 0) broadcastState();
          if (amHost || A.seq > 0) broadcastAlk();
        }
        break;
      case "room_leave": if (msg.nick !== me.nick) completeExplicitLeave(msg.nick); break;
      case "resign": if (amHost) hostResign(msg.by || msg.nick, msg.nick); break;
      case "alk_state": applyAlkState(msg.state); break;
      case "alk_map": if (amHost) hostAlkMapSelection(msg.by, msg.mapId); break;
      case "alk_map_mode": if (amHost) hostAlkMapMode(msg.by, msg.mode); break;
      case "alk_roulette": onRemoteAlkRoulette(msg); break;
      case "alk_seat": if (amHost) hostAlkSeat(msg.by, msg.nick, msg.seat); break;
      case "alk_begin_req": if (msg.to === me.nick) showBeginModal("alk", msg.from, msg.gseq); break;
      case "alk_begin_res": onBeginResponse("alk", msg); break;
      case "alk_swap_req": if (msg.to === me.nick) showSwapModal("alk", msg.from, msg.gseq); break;
      case "alk_swap_res": onSwapResponse("alk", msg); break;
      case "alk_begin": if (amHost) alkBegin(msg.by); break;
      case "alk_place": if (msg.nick !== me.nick && window.Alkkagi && A.mode === "territory") { Alkkagi.placeActive(msg.x); renderAlkUI(); } break;
      case "alk_flick": if (amHost) hostAlkFlick(msg.nick, msg.idx, msg.vx, msg.vy, msg.px); break;
      case "alk_move": onAlkMove(msg.idx, msg.vx, msg.vy, msg.fin); break;
      case "alk_set_timer": if (amHost && (msg.by === ADMIN || msg.by === hostNick)) setAlkTimer(msg.sec); break;
      case "alk_timer": if (msg.by === hostNick || msg.by === ADMIN) applyAlkTimerMessage(msg); break;
      case "move": if (amHost) hostApplyMove(msg.nick, msg.r, msg.c); break;
      case "begin_req": if (msg.to === me.nick) showBeginModal("omok", msg.from, msg.gseq); break;
      case "begin_res": onBeginResponse("omok", msg); break;
      case "swap_req": if (msg.to === me.nick) showSwapModal("omok", msg.from, msg.gseq); break;
      case "swap_res": onSwapResponse("omok", msg); break;
      case "begin": if (amHost && !G.started && (msg.gseq == null || msg.gseq === G.gameSeq)) beginGame(msg.by); break;
      case "seat": if (amHost) hostApplySeat(msg.by, msg.nick, msg.seat); break;
      case "set_timer": if (amHost && (msg.by === ADMIN || msg.by === hostNick)) setTimer(msg.sec); break;
      case "toggle_pause": if (amHost && (msg.by === ADMIN || msg.by === hostNick)) setManualPause(!!msg.paused); break;
      case "chat":
        var chatGame = gameFamily(msg.game || "omok"), chatCtrl = gameController(chatGame);
        if (msg.nick !== me.nick && msg.relayBy !== me.nick
            && (!chatCtrl || !chatCtrl.canChat || chatCtrl.canChat(msg.nick))) {
          noteActiveRoomSpeaker(msg.nick);
          addChatTo(chatGame, msg.nick, msg.text, true, msg.overlaySide === "right" ? "right" : "");
        }
        break;
      case "undo_req": if (msg.to === me.nick) showUndoModal(msg.from, msg.gseq, msg.hlen); break;
      case "undo_res":
        $("undo-modal").classList.add("hidden");
        if (msg.accept) {
          if (amHost) {
            if (!G.over && msg.gseq === G.gameSeq && G.history.length === msg.hlen) { performUndo(); }
            else { Net.send({ t: "chat", nick: "__sys", text: "상황이 바뀌어 무르기를 적용하지 못했어요" }); }
          }
          toast("한 수 되돌렸어요");
        } else { toast("무르기를 거절했어요"); }
        break;
      case "void_req": if (msg.to === me.nick) showVoidModal(msg.from, msg.gseq); break;
      case "void_res":
        $("void-modal").classList.add("hidden");
        if (msg.accept) { if (amHost && !G.over && msg.gseq === G.gameSeq) hostVoidGame(msg.from); toast("대국을 무효 처리했어요"); }
        else if (msg.from === me.nick) { toast("상대가 무효를 거절했어요"); $("leave-modal").classList.remove("hidden"); }
        break;
      case "drawask_res": if (amHost) hostDrawAskResponse(msg.nick, msg.accept, msg.gseq); break;
      case "draw_req": if (msg.to === me.nick) showDrawModal(msg.from, msg.gseq); break;
      case "draw_res":
        $("draw-modal").classList.add("hidden");
        if (msg.accept) { if (amHost && !G.over && msg.gseq === G.gameSeq) hostDrawGame(); toast("무승부로 대국을 마쳤어요"); }
        else if (msg.from === me.nick) toast("상대가 무승부를 거절했어요");
        break;
    }
  }

  function snapshot() {
    return {
      board: G.board, turn: G.turn, lastMove: G.lastMove, over: G.over, winner: G.winner, draw: G.draw,
      seats: G.seats, timerSec: G.timerSec, moveDeadline: G.moveDeadline,
      moveRemainMs: G.moveDeadline ? Math.max(0, G.moveDeadline - Date.now()) : null,
      rev: G.rev, gameSeq: G.gameSeq, history: G.history, aiLevel: G.aiLevel, resultId: G.resultId,
      started: G.started, lastPlayers: G.lastPlayers, resultAt: G.resultAt, resultInfo: G.resultInfo, winChatText: G.winChatText,
      winningLine: G.winningLine, winRevealUntil: G.winRevealUntil, winRevealRemainMs: G.winRevealUntil ? Math.max(0, G.winRevealUntil - Date.now()) : null,
      manualPaused: G.manualPaused, paused: G.paused, pausedRemainMs: G.pausedRemainMs,
      drawAsk: G.drawAsk, drawAskDone: G.drawAskDone
    };
  }
  function broadcastState() { if (netMode) Net.send({ t: "state", state: snapshot() }); }
  function applyState(s) {
    if (!s || (typeof s.rev === "number" && s.rev < G.rev)) return;
    if (!Renju.isValidBoard(s.board)) return;
    G.board = s.board; G.turn = s.turn; G.lastMove = s.lastMove;
    G.over = s.over; G.winner = s.winner; G.draw = !!s.draw; G.seats = s.seats;
    var hasAiSeat = G.seats && (G.seats.black === AI_NICK || G.seats.white === AI_NICK);
    G.aiLevel = hasAiSeat ? normalizeAiLevel(s.aiLevel) : null;
    if (G.aiLevel) omokAI.level = G.aiLevel;
    G.timerSec = s.timerSec;
    G.moveDeadline = (typeof s.moveRemainMs === "number") ? (Date.now() + s.moveRemainMs) : s.moveDeadline;
    G.rev = s.rev || 0; G.gameSeq = s.gameSeq || 0;
    if (G.resultId !== s.resultId) G.recorded = false;
    G.resultId = typeof s.resultId === "string" ? s.resultId : null;
    if (instantReplay && instantReplay.gameSeq !== G.gameSeq) discardInstantReplay();
    G.history = s.history || [];
    G.started = !!s.started; G.lastPlayers = s.lastPlayers || null; G.resultAt = s.resultAt || null; G.resultInfo = s.resultInfo || null; G.winChatText = s.winChatText || null;
    G.winningLine = s.winningLine || null;
    G.winRevealUntil = (typeof s.winRevealRemainMs === "number") ? (Date.now() + s.winRevealRemainMs) : (s.winRevealUntil || null);
    if (G.over && !G.draw && !G.winningLine && G.lastMove) G.winningLine = findWinningLine(G.board, G.lastMove.r, G.lastMove.c, G.winner);
    G.manualPaused = !!s.manualPaused;
    G.paused = !!s.paused; G.pausedRemainMs = (typeof s.pausedRemainMs === "number") ? s.pausedRemainMs : null;
    G.drawAsk = s.drawAsk || null; G.drawAskDone = !!s.drawAskDone;
    maybeSeatSound();
    syncTimerChips(); syncPauseButton(); updateTurnUI(); renderPlayersList(); render(); updateCenterButton(); updateDrawAskUI();
    if (G.over) {
      if (winShownSeq !== G.gameSeq) showWinAfterReveal();
      else { renderWinResult(); showWinChatOnce("omok", G.gameSeq, G.winChatText); }
    } else {
      liveSeq = G.gameSeq;
      clearWinRevealSchedule();
      G.winRevealUntil = null;
      winShownSeq = -1; resultCalcSeq = -1; omokWinChatSeq = -1; $("omok-win").classList.add("hidden");
    }
  }

  // ---------- 착수 ----------
  function myMoveAllowed() {
    if (G.over) return false;
    return G.seats[colorName(G.turn)] === me.nick;
  }
  function submitMove(r, c) {
    if (G.over || !G.started) return;
    if (G.paused) { toast(G.manualPaused ? "일시정지 중이에요" : "상대 재접속을 기다리는 중이에요"); return; }
    if (netMode) {
      if (!myMoveAllowed()) {
        var mine = (G.seats.black === me.nick || G.seats.white === me.nick);
        toast(mine ? "지금은 상대 차례예요" : "관전 중이에요");
        return;
      }
      Net.send({ t: "move", nick: me.nick, r: r, c: c });
    } else {
      hostApplyMove(me.nick, r, c);
    }
  }

  function boardFull() {
    for (var r = 0; r < SIZE; r++) for (var c = 0; c < SIZE; c++) if (G.board[r][c] === 0) return false;
    return true;
  }

  function clearWinRevealSchedule() {
    if (winRevealTimerId) { clearTimeout(winRevealTimerId); winRevealTimerId = null; }
    if (winRevealAnimId) {
      if (window.cancelAnimationFrame) window.cancelAnimationFrame(winRevealAnimId);
      else clearTimeout(winRevealAnimId);
      winRevealAnimId = null;
    }
  }

  function clearOmokWinReveal() {
    clearWinRevealSchedule();
    G.winningLine = null;
    G.winRevealUntil = null;
  }

  function findWinningLine(board, r, c, color) {
    var dirs = [[1, 0], [0, 1], [1, 1], [1, -1]];
    for (var d = 0; d < dirs.length; d++) {
      var dr = dirs[d][0], dc = dirs[d][1];
      var line = [{ r: r, c: c }];
      var nr = r + dr, nc = c + dc;
      while (nr >= 0 && nr < SIZE && nc >= 0 && nc < SIZE && board[nr][nc] === color) {
        line.push({ r: nr, c: nc });
        nr += dr; nc += dc;
      }
      nr = r - dr; nc = c - dc;
      while (nr >= 0 && nr < SIZE && nc >= 0 && nc < SIZE && board[nr][nc] === color) {
        line.unshift({ r: nr, c: nc });
        nr -= dr; nc -= dc;
      }
      if (line.length >= 5) return line;
    }
    return null;
  }

  function shouldRevealOmokWin() {
    return !!(G.over && !G.draw && G.winner && G.winRevealUntil &&
      Date.now() < G.winRevealUntil && G.winningLine && G.winningLine.length >= 5);
  }

  function scheduleWinRevealAnimation(seq) {
    if (!shouldRevealOmokWin() || winShownSeq === seq) return;
    if (winRevealAnimId) {
      if (window.cancelAnimationFrame) window.cancelAnimationFrame(winRevealAnimId);
      else clearTimeout(winRevealAnimId);
      winRevealAnimId = null;
    }
    function tick() {
      winRevealAnimId = null;
      if (!G.over || G.gameSeq !== seq || winShownSeq === seq || instantReplay) return;
      render();
      if (shouldRevealOmokWin()) {
        winRevealAnimId = window.requestAnimationFrame ? window.requestAnimationFrame(tick) : setTimeout(tick, 80);
      }
    }
    tick();
  }

  function showWinAfterReveal() {
    if (!G.over || winShownSeq === G.gameSeq) return;
    if (shouldRevealOmokWin()) {
      clearWinRevealSchedule();
      $("omok-win").classList.add("hidden");
      var seq = G.gameSeq;
      scheduleWinRevealAnimation(seq);
      winRevealTimerId = setTimeout(function () {
        winRevealTimerId = null;
        if (!G.over || G.gameSeq !== seq || winShownSeq === seq || instantReplay) return;
        render();
        showWin();
      }, Math.max(0, G.winRevealUntil - Date.now()));
      return;
    }
    showWin();
  }

  function hostApplyMove(nick, r, c) {
    if (G.over || !G.started || G.paused) return;
    if (netMode && G.seats[colorName(G.turn)] !== nick) return;
    var res = Renju.checkMove(G.board, r, c, G.turn);
    if (!res.legal) { if (nick === me.nick) toast(reasonText(res.reason)); return; }
    clearProHint(true);
    G.board[r][c] = G.turn;
    G.lastMove = { r: r, c: c };
    if (!G.history) G.history = [];
    G.history.push({ r: r, c: c, color: G.turn });
    if (res.win) {
      G.over = true; G.winner = G.turn; G.draw = false;
      G.winningLine = findWinningLine(G.board, r, c, G.turn);
      G.winRevealUntil = Date.now() + WIN_REVEAL_MS;
      announceOmokWinChat(); endGame(); return;
    }
    if (boardFull()) { G.over = true; G.winner = 0; G.draw = true; clearOmokWinReveal(); endGame(); return; }
    if (!G.drawAskDone && !G.drawAsk && isRealTwoPlayerGame() && G.history.length >= DRAW_ASK_MOVES) {
      G.drawAsk = { gseq: G.gameSeq, black: null, white: null };
    }
    G.turn = (G.turn === BLACK) ? WHITE : BLACK;
    G.moveDeadline = G.timerSec ? Date.now() + G.timerSec * 1000 : null;
    G.rev++;
    broadcastState(); updateTurnUI(); render();
    aiTick();
  }

  function endGame() {
    cancelAiSearch();
    G.started = false;
    G.resultAt = new Date().toISOString();
    G.resultInfo = null;
    G.manualPaused = false; G.paused = false; G.pausedRemainMs = null; clearAllGrace();
    G.rev++;
    stopHostTimer();
    broadcastState();
    recordResult();
    updateTurnUI(); render(); showWinAfterReveal(); updateCenterButton();
  }

  function recordResult() {
    if (G.recorded) return;
    if (!netMode || !amHost) return;
    var b = G.seats.black, w = G.seats.white;
    if (!b || !w || b === w) return;
    if (b === AI_NICK || w === AI_NICK) return;
    var winner = G.draw ? "draw" : (G.winner === BLACK ? "black" : "white");
    queueRecordedGame("omok", G, { black: b, white: w }, winner);
  }

  function queueRecordedGame(game, state, pair, winner) {
    if (!window.Db || !Db.queueGameResult || state.recorded) return;
    if (!state.resultId) state.resultId = Db.createGameResultId();
    Db.queueGameResult({ id: state.resultId, owner: me.nick, game: game, black: pair.black, white: pair.white,
      winner: winner, moves: game === "omok" ? G.history : null }, onGameResultStatus);
  }
  function onGameResultStatus(status, item) {
    if (item.owner !== me.nick) return;
    if (status === "saved") {
      var state = item.game === "omok" ? G : A;
      if (state.resultId === item.id) state.recorded = true;
      Net.sendLobby({ t: "scores", game: item.game });
      refreshScores();
    } else if (status === "storage_failed") toast("결과 임시 보관에 실패했어요. 저장이 끝날 때까지 이 창을 유지해 주세요.");
    else toast("대국 결과를 저장하지 못했어요. 연결이 복구되면 자동으로 다시 저장해요.");
  }

  // ---------- 무르기 ----------
  var undoCooldownUntil = 0;
  function startUndoCooldown() {
    undoCooldownUntil = Date.now() + REQUEST_COOLDOWN_MS;
    var b = $("undo-btn"); if (!b) return;
    b.disabled = true; b.classList.add("cooldown");
    setTimeout(function () { b.disabled = false; b.classList.remove("cooldown"); }, REQUEST_COOLDOWN_MS);
  }
  function sendUndoRequest() {
    if (G.over) { toast("대국이 끝났어요"); return; }
    if (!G.history || !G.history.length) { toast("무를 수가 없어요"); return; }
    if (G.seats.black === AI_NICK || G.seats.white === AI_NICK) {
      cancelAiSearch();
      performUndo(true);
      return;
    }
    if (Date.now() < undoCooldownUntil) { toast("무르기는 10초 뒤에 다시 쓸 수 있어요"); return; }
    if (!netMode) { performUndo(); startUndoCooldown(); return; }
    var lastColor = (G.turn === BLACK) ? WHITE : BLACK;
    var lastMover = G.seats[colorName(lastColor)];
    var opponent = G.seats[colorName(G.turn)];
    if (me.nick !== lastMover) { toast("내가 방금 둔 수만 무르기 요청할 수 있어요"); return; }
    if (!opponent) { toast("상대가 없어요"); return; }
    Net.send({ t: "undo_req", from: me.nick, to: opponent, gseq: G.gameSeq, hlen: G.history.length });
    startUndoCooldown();
    toast("무르기 요청을 보냈어요");
  }
  function showUndoModal(from, gseq, hlen) {
    undoReqCtx = { gseq: gseq, hlen: hlen };
    $("undo-text").textContent = from + "님이 한 수 무르기를 요청했어요.";
    $("undo-modal").classList.remove("hidden");
  }
  function performUndo(resumeAi) {
    if (netMode && !amHost) return;
    if (G.over || !G.history || !G.history.length) return;
    clearProHint(true);
    var last = G.history.pop();
    G.board[last.r][last.c] = 0;
    G.turn = last.color;
    var prev = G.history.length ? G.history[G.history.length - 1] : null;
    G.lastMove = prev ? { r: prev.r, c: prev.c } : null;
    G.moveDeadline = G.timerSec ? Date.now() + G.timerSec * 1000 : null;
    G.rev++;
    broadcastState();
    updateTurnUI(); render();
    if (resumeAi && omokAI.on && G.started && !G.over) aiTick();
  }

  // ---------- 무승부 ----------
  function isRealTwoPlayerGame() {
    var b = G.seats.black, w = G.seats.white;
    return !!(b && w && b !== w && b !== AI_NICK && w !== AI_NICK);
  }
  function updateDrawAskUI() {
    var ov = $("draw-ask"); if (!ov) return;
    var da = G.drawAsk;
    if (!da || da.gseq !== G.gameSeq || G.over || !isOmokFamily(curGame)) { ov.classList.add("hidden"); return; }
    var mySeat = (G.seats.black === me.nick) ? "black" : (G.seats.white === me.nick) ? "white" : null;
    if (!mySeat || da[mySeat] != null) { ov.classList.add("hidden"); return; }
    ov.classList.remove("hidden");
  }
  function respondDrawAskAuto(accept) {
    var da = G.drawAsk; if (!da) return;
    $("draw-ask").classList.add("hidden");
    if (!netMode) { hostDrawAskResponse(me.nick, accept, da.gseq); return; }
    Net.send({ t: "drawask_res", nick: me.nick, gseq: da.gseq, accept: accept });
  }
  function hostDrawAskResponse(nick, accept, gseq) {
    if (netMode && !amHost) return;
    var da = G.drawAsk;
    if (!da || da.gseq !== gseq || da.gseq !== G.gameSeq || !G.started || G.over) return;
    var col = (G.seats.black === nick) ? "black" : (G.seats.white === nick) ? "white" : null;
    if (!col || da[col] != null) return;
    da[col] = accept;
    if (da.black === true && da.white === true) {
      G.drawAsk = null; G.drawAskDone = true;
      hostDrawGame();
      return;
    }
    if (da.black === false || da.white === false) { G.drawAsk = null; G.drawAskDone = true; }
    G.rev++;
    broadcastState();
  }
  function hostDrawGame() {
    if (netMode && !amHost) return;
    if (!G.started || G.over) return;
    G.drawAsk = null;
    G.winner = 0; G.over = true; G.draw = true; clearOmokWinReveal();
    Net.send({ t: "chat", nick: "__sys", text: "무승부로 대국이 끝났어요" });
    endGame();
  }
  var drawReqFrom = null, drawReqGseq = 0, drawCooldownUntil = 0;
  function startDrawCooldown() {
    drawCooldownUntil = Date.now() + REQUEST_COOLDOWN_MS;
    var b = $("draw-btn"); if (!b) return;
    b.disabled = true; b.classList.add("cooldown");
    setTimeout(function () { b.disabled = false; b.classList.remove("cooldown"); }, REQUEST_COOLDOWN_MS);
  }
  function sendDrawRequest() {
    var mySeat = (G.seats.black === me.nick) ? "black" : (G.seats.white === me.nick) ? "white" : null;
    if (!mySeat) { toast("앉은 사람만 제안할 수 있어요"); return; }
    if (!G.started || G.over) { toast("대국 중에만 제안할 수 있어요"); return; }
    if (Date.now() < drawCooldownUntil) { toast("무승부 제안은 10초 뒤에 다시 쓸 수 있어요"); return; }
    var opp = mySeat === "black" ? G.seats.white : G.seats.black;
    if (!opp || opp === me.nick) { toast("상대가 없어요"); return; }
    if (!netMode) { hostDrawGame(); return; }
    Net.send({ t: "draw_req", from: me.nick, to: opp, gseq: G.gameSeq });
    startDrawCooldown();
    toast("무승부를 제안했어요");
  }
  function showDrawModal(from, gseq) {
    drawReqFrom = from; drawReqGseq = gseq || 0;
    $("draw-text").textContent = from + "님이 무승부를 제안했어요.\n동의하면 승패 없이 대국이 끝나요.";
    $("draw-modal").classList.remove("hidden");
  }

  function beginGameTitle(game) {
    return gameName(game === curGame ? (curRoomGame || game) : game);
  }
  function beginSeats(game) {
    return isAlkFamily(game) ? A.seats : G.seats;
  }
  function beginSeq(game) {
    return isAlkFamily(game) ? A.gameSeq : G.gameSeq;
  }
  function beginStarted(game) {
    return isAlkFamily(game) ? A.started : G.started;
  }
  function beginOpponent(game, nick) {
    var seats = beginSeats(game);
    if (!seats || !seats.black || !seats.white || seats.black === seats.white) return null;
    if (isOmokFamily(game) && (seats.black === AI_NICK || seats.white === AI_NICK)) return null;
    if (seats.black === nick) return seats.white;
    if (seats.white === nick) return seats.black;
    return null;
  }
  var beginCooldownUntil = 0;
  function startBeginCooldown() {
    beginCooldownUntil = Date.now() + REQUEST_COOLDOWN_MS;
    ["center-btn", "alk-random-start-btn", "alk-select-start-btn", "omok-again", "alk-again"].forEach(function (id) {
      var b = $(id); if (!b) return;
      b.disabled = true; b.classList.add("cooldown");
      setTimeout(function () { b.disabled = false; b.classList.remove("cooldown"); }, REQUEST_COOLDOWN_MS);
    });
  }
  function sendBeginRequest(game) {
    if (!netMode || beginStarted(game)) return false;
    var opp = beginOpponent(game, me.nick);
    if (!opp) return false;
    if (Date.now() < beginCooldownUntil) { toast("대국 신청은 10초 뒤에 다시 보낼 수 있어요"); return true; }
    Net.send({ t: isAlkFamily(game) ? "alk_begin_req" : "begin_req", from: me.nick, to: opp, gseq: beginSeq(game) });
    startBeginCooldown();
    toast(opp + "님에게 대국 신청을 보냈어요. 상대가 수락하면 시작됩니다", 3200);
    return true;
  }
  function showBeginModal(game, from, gseq) {
    if (!from || from === me.nick || beginStarted(game)) return;
    if (gseq != null && gseq !== beginSeq(game)) return;
    if (beginOpponent(game, from) !== me.nick) return;
    beginReqCtx = { game: game, from: from, gseq: gseq == null ? beginSeq(game) : gseq };
    $("begin-text").textContent = from + "님이 " + beginGameTitle(game) + " 대국을 신청했어요.\n수락하면 바로 시작해요.";
    $("begin-modal").classList.remove("hidden");
  }
  function respondBeginRequest(accept) {
    var ctx = beginReqCtx;
    $("begin-modal").classList.add("hidden");
    beginReqCtx = null;
    if (!ctx) return;
    var t = isAlkFamily(ctx.game) ? "alk_begin_res" : "begin_res";
    Net.send({ t: t, accept: !!accept, from: me.nick, to: ctx.from, gseq: ctx.gseq });
    if (accept) toast("대국 신청을 수락했어요");
  }
  function onBeginResponse(game, msg) {
    var requester = msg.to || msg.by;
    if (!requester) return;
    if (msg.accept) {
      var samePair = beginOpponent(game, requester) === msg.from;
      var sameSeq = msg.gseq == null || msg.gseq === beginSeq(game);
      if (amHost && samePair && sameSeq && !beginStarted(game)) {
        if (isAlkFamily(game)) alkBegin(requester);
        else beginGame(requester);
      }
      if (requester === me.nick) toast("상대가 대국 신청을 수락했어요");
    } else if (requester === me.nick) {
      toast("상대가 대국 신청을 거절했어요");
    }
  }

  function swapOver(game) {
    return game === "alk" ? A.over : G.over;
  }
  function swapOpponent(game, nick) {
    if (beginStarted(game) || swapOver(game)) return null;
    return beginOpponent(game, nick);
  }
  var swapCooldownUntil = 0;
  function startSwapCooldown() {
    swapCooldownUntil = Date.now() + REQUEST_COOLDOWN_MS;
    ["swap-btn", "alk-swap-btn"].forEach(function (id) {
      var b = $(id); if (!b) return;
      b.disabled = true; b.classList.add("cooldown");
      setTimeout(function () { b.disabled = false; b.classList.remove("cooldown"); }, REQUEST_COOLDOWN_MS);
    });
  }
  function requestSeatSwap(game) {
    if (!netMode) return;
    var opp = swapOpponent(game, me.nick);
    if (!opp) { toast("두 사람이 앉아 있고 대국 전일 때만 자리 체인지할 수 있어요"); return; }
    if (Date.now() < swapCooldownUntil) { toast("자리 체인지는 10초 뒤에 다시 요청할 수 있어요"); return; }
    Net.send({ t: game === "alk" ? "alk_swap_req" : "swap_req", from: me.nick, to: opp, gseq: beginSeq(game) });
    startSwapCooldown();
    toast(opp + "님에게 자리 체인지를 요청했어요", 3200);
  }
  function showSwapModal(game, from, gseq) {
    if (!from || from === me.nick) return;
    if (gseq != null && gseq !== beginSeq(game)) return;
    if (swapOpponent(game, from) !== me.nick) return;
    swapReqCtx = { game: game, from: from, gseq: gseq == null ? beginSeq(game) : gseq };
    var swapText = $("swap-text"), swapModal = $("swap-modal");
    if (!swapText || !swapModal) { swapReqCtx = null; return; }
    swapText.textContent = from + "님이 " + beginGameTitle(game) + " 흑·백 자리를 바꾸자고 요청했어요.\n수락하면 바로 자리가 바뀝니다.";
    swapModal.classList.remove("hidden");
  }
  function respondSwapRequest(accept) {
    var ctx = swapReqCtx;
    var swapModal = $("swap-modal");
    if (swapModal) swapModal.classList.add("hidden");
    swapReqCtx = null;
    if (!ctx) return;
    Net.send({ t: ctx.game === "alk" ? "alk_swap_res" : "swap_res", accept: !!accept, from: me.nick, to: ctx.from, gseq: ctx.gseq });
    if (accept) toast("자리 체인지를 수락했어요");
  }
  function onSwapResponse(game, msg) {
    var requester = msg.to || msg.by;
    if (!requester) return;
    if (msg.accept) {
      var samePair = swapOpponent(game, requester) === msg.from;
      var sameSeq = msg.gseq == null || msg.gseq === beginSeq(game);
      if (amHost && samePair && sameSeq) hostSwapSeats(game);
      if (requester === me.nick) toast("상대가 자리 체인지를 수락했어요");
    } else if (requester === me.nick) {
      toast("상대가 자리 체인지를 거절했어요");
    }
  }
  function hostSwapSeats(game) {
    if (netMode && !amHost) return;
    if (!swapOpponent(game, beginSeats(game).black)) return;
    if (game === "alk") {
      var aw = A.seats.white;
      A.seats.white = A.seats.black;
      A.seats.black = aw;
      A.seq++;
      if (window.Alkkagi) Alkkagi.setMeta(A.turn, A.seats, A.started, A.over, A.winner);
      broadcastAlk(); renderAlkUI(); renderPlayersList(); renderPresenceUI();
      return;
    }
    var w = G.seats.white;
    G.seats.white = G.seats.black;
    G.seats.black = w;
    omokAI.on = false;
    G.rev++;
    broadcastState();
    renderPlayersList(); updateTurnUI(); render(); updateCenterButton();
  }

  function beginGame(by) {
    if (netMode && !amHost) return;
    if (!(G.seats.black && G.seats.white)) { if (by === me.nick) toast("흑·백 두 자리가 다 차야 시작해요"); return; }
    if (netMode && by !== G.seats.black && by !== G.seats.white && by !== ADMIN) return;
    discardInstantReplay();
    clearProHint(true);
    omokAI.on = (G.seats.white === AI_NICK || G.seats.black === AI_NICK);
    G.aiLevel = omokAI.on ? normalizeAiLevel(G.aiLevel || omokAI.level) : null;
    G.board = Renju.emptyBoard();
    G.turn = BLACK; G.lastMove = null; G.history = [];
    G.over = false; G.winner = 0; G.draw = false; G.recorded = false;
    G.resultId = window.Db && Db.createGameResultId ? Db.createGameResultId() : null;
    G.drawAsk = null; G.drawAskDone = false;
    G.resultAt = null; G.resultInfo = null; G.winChatText = null; clearOmokWinReveal();
    G.started = true;
    G.manualPaused = false; G.paused = false; G.pausedRemainMs = null; clearAllGrace();
    G.lastPlayers = { black: G.seats.black, white: G.seats.white };
    G.moveDeadline = G.timerSec ? Date.now() + G.timerSec * 1000 : null;
    G.gameSeq = (G.gameSeq || 0) + 1;
    G.rev++;
    beginReqCtx = null; $("begin-modal").classList.add("hidden");
    $("omok-win").classList.add("hidden");
    broadcastState();
    startHostTimer(); updateTurnUI(); render(); updateCenterButton();
  }
  function resetToWaiting() {
    cancelAiSearch();
    discardInstantReplay();
    if (G.seats.black !== AI_NICK && G.seats.white !== AI_NICK) G.aiLevel = null;
    G.board = Renju.emptyBoard();
    G.turn = BLACK; G.lastMove = null; G.history = [];
    G.over = false; G.winner = 0; G.draw = false; G.recorded = false;
    G.resultId = window.Db && Db.createGameResultId ? Db.createGameResultId() : null;
    G.drawAsk = null; G.drawAskDone = false;
    G.resultAt = null; G.resultInfo = null; G.winChatText = null; clearOmokWinReveal();
    G.started = false;
    G.manualPaused = false; G.paused = false; G.pausedRemainMs = null; clearAllGrace();
    G.moveDeadline = null;
    G.gameSeq = (G.gameSeq || 0) + 1;
    G.rev++;
    $("omok-win").classList.add("hidden");
    broadcastState();
    stopHostTimer(); updateTurnUI(); render(); updateCenterButton();
  }
  function forfeitGame(pair, winnerColor) {
    if (!netMode || !amHost) return;
    if (window.Db && pair.black && pair.white && pair.black !== pair.white && pair.black !== AI_NICK && pair.white !== AI_NICK) {
      queueRecordedGame("omok", G, pair, winnerColor === BLACK ? "black" : "white");
    }
    var winnerNick = winnerColor === BLACK ? pair.black : pair.white;
    var loserNick = winnerColor === BLACK ? pair.white : pair.black;
    Net.send({ t: "chat", nick: "__sys", text: loserNick + "님이 나가서 " + winnerNick + "님 승리 (기권)" });
  }

  // ---------- 기권(자리 유지, 이번 판만 짐) ----------
  function requestResign() {
    if (!(G.seats.black === me.nick || G.seats.white === me.nick)) { toast("앉은 사람만 기권할 수 있어요"); return; }
    if (!G.started || G.over) { toast("대국 중에만 기권할 수 있어요"); return; }
    if (!netMode) { hostResign(me.nick, me.nick); return; }
    Net.send({ t: "resign", by: me.nick, nick: me.nick });
  }
  function hostResign(by, nick) {
    if (netMode && !amHost) return;
    if (by !== nick && by !== ADMIN) return;
    if (!G.started || G.over) return;
    if (!G.seats.black || !G.seats.white) return;
    var col = (G.seats.black === nick) ? BLACK : (G.seats.white === nick) ? WHITE : 0;
    if (!col) return;
    var winnerColor = (col === BLACK) ? WHITE : BLACK;
    var winnerNick = (winnerColor === BLACK) ? G.seats.black : G.seats.white;
    G.winner = winnerColor; G.over = true; G.draw = false; clearOmokWinReveal();
    Net.send({ t: "chat", nick: "__sys", text: nick + "님이 기권 — " + winnerNick + "님 승리" });
    endGame();
  }

  // ---------- 무효(상대 동의) ----------
  var voidCooldownUntil = 0;
  function startVoidCooldown() {
    voidCooldownUntil = Date.now() + REQUEST_COOLDOWN_MS;
    var b = $("leave-void"); if (!b) return;
    b.disabled = true; b.classList.add("cooldown");
    setTimeout(function () { b.disabled = false; b.classList.remove("cooldown"); }, REQUEST_COOLDOWN_MS);
  }
  function sendVoidRequest() {
    var mySeat = (G.seats.black === me.nick) ? "black" : (G.seats.white === me.nick) ? "white" : null;
    if (!mySeat) { $("leave-modal").classList.add("hidden"); requestSeat(me.nick, "spec"); return; }
    if (!G.started || G.over) { $("leave-modal").classList.add("hidden"); requestSeat(me.nick, "spec"); return; }
    var opp = mySeat === "black" ? G.seats.white : G.seats.black;
    if (!opp) { toast("상대가 없어요"); return; }
    if (netMode && Date.now() < voidCooldownUntil) { toast("무효 요청은 10초 뒤에 다시 보낼 수 있어요"); return; }
    $("leave-modal").classList.add("hidden");
    if (!netMode) { hostVoidGame(me.nick); return; }
    Net.send({ t: "void_req", from: me.nick, to: opp, gseq: G.gameSeq });
    startVoidCooldown();
    toast("무효 처리를 상대에게 부탁했어요");
  }
  function showVoidModal(from, gseq) {
    voidReqFrom = from; voidReqGseq = gseq || 0;
    $("void-text").textContent = from + "님이 사정이 있어 대국 무효를 부탁했어요.\n수락하면 승패 없이 대국이 끝나요.";
    $("void-modal").classList.remove("hidden");
  }
  function hostVoidGame(requesterNick) {
    if (netMode && !amHost) return;
    if (G.seats.black === requesterNick) G.seats.black = null;
    if (G.seats.white === requesterNick) G.seats.white = null;
    Net.send({ t: "chat", nick: "__sys", text: requesterNick + "님의 요청으로 대국을 무효 처리했어요" });
    resetToWaiting();
  }

  function copyInstantReplayMoves(moves) {
    var copy = [];
    for (var i = 0; i < (moves || []).length; i++) {
      var move = moves[i];
      if (!move || move.r < 0 || move.r >= SIZE || move.c < 0 || move.c >= SIZE) continue;
      if (move.color !== BLACK && move.color !== WHITE) continue;
      copy.push({ r: move.r, c: move.c, color: move.color });
    }
    return copy;
  }
  function instantReplayPosition() {
    if (!instantReplay) return { board: G.board, lastMove: G.lastMove, moveCount: (G.history || []).length };
    var board = Renju.emptyBoard(), lastMove = null;
    var limit = Math.max(0, Math.min(instantReplay.moves.length, instantReplay.index));
    for (var i = 0; i < limit; i++) {
      var move = instantReplay.moves[i];
      board[move.r][move.c] = move.color;
      lastMove = { r: move.r, c: move.c };
    }
    return { board: board, lastMove: lastMove, moveCount: limit };
  }
  function discardInstantReplay() {
    instantReplay = null;
    var controls = $("instant-replay-controls");
    if (controls) controls.classList.add("hidden");
    var screen = $("game");
    if (screen) screen.classList.remove("instant-replay-active");
  }
  function updateInstantReplayUI() {
    if (!instantReplay) return;
    var index = instantReplay.index, total = instantReplay.moves.length;
    var count = $("instant-replay-count");
    if (count) count.textContent = index + " / " + total + "수";
    var first = $("instant-replay-first"), prev = $("instant-replay-prev");
    var next = $("instant-replay-next"), last = $("instant-replay-last");
    if (first) first.disabled = index === 0;
    if (prev) prev.disabled = index === 0;
    if (next) next.disabled = index === total;
    if (last) last.disabled = index === total;
  }
  function setInstantReplayIndex(index) {
    if (!instantReplay) return;
    instantReplay.index = Math.max(0, Math.min(instantReplay.moves.length, index));
    updateInstantReplayUI();
    render();
  }
  function startInstantReplay() {
    if (!G.over) return;
    var moves = copyInstantReplayMoves(G.history);
    if (!moves.length) { toast("복기할 수순이 없어요"); return; }
    instantReplay = { gameSeq: G.gameSeq, moves: moves, index: 0 };
    $("omok-win").classList.add("hidden");
    $("instant-replay-controls").classList.remove("hidden");
    $("game").classList.add("instant-replay-active");
    updateInstantReplayUI();
    render();
  }
  function closeInstantReplay() {
    if (!instantReplay) return;
    discardInstantReplay();
    render();
    if (G.over) {
      renderWinResult();
      $("omok-win").classList.remove("hidden");
    }
  }

  function showWin() {
    if (!isOmokFamily(curGame)) return;
    var t;
    if (G.draw) t = "무승부!";
    else {
      var nm = seatDisplay(seatName(colorName(G.winner)));
      t = nm ? (nm + "님 승리!") : ((G.winner === BLACK ? "흑" : "백") + " 승리!");
    }
    $("omok-wintext").textContent = t;
    var replayButton = $("omok-instant-replay");
    if (replayButton) replayButton.classList.toggle("hidden", !G.history || !G.history.length);
    renderWinResult();
    $("omok-win").classList.remove("hidden");
    winShownSeq = G.gameSeq;
    showWinChatOnce("omok", G.gameSeq, G.winChatText);
    if (!G.draw) playSample(winBuffer);
    setTimeout(refreshScores, 800);
    buildResultInfoAsync();
  }
  function renderWinResult() {
    var box = $("win-result-list"); if (!box) return;
    var info = G.resultInfo;
    if (!info || !info.players || !info.players.length) {
      box.innerHTML = "";
      box.classList.add("hidden");
      return;
    }
    box.innerHTML = info.players.map(function (p) {
      var delta = p.delta || 0;
      var dcls = delta > 0 ? "up" : delta < 0 ? "down" : "same";
      var dtext = (delta > 0 ? "+" : "") + delta;
      var rankHtml = "";
      if (p.rankText) {
        if (p.rankMove > 0) rankHtml = '<span class="rank-move up">▲ ' + esc(p.rankText) + '</span>';
        else if (p.rankMove < 0) rankHtml = '<span class="rank-move down">▼ ' + esc(p.rankText) + '</span>';
        else rankHtml = '<span class="rank-static">' + esc(p.rankText) + '</span>';
      }
      return '<div class="win-result-row">'
        + '<div class="win-result-name"><span class="nick">' + esc(p.nick) + '</span>' + rankHtml + '</div>'
        + '<div class="win-result-score">' + p.score + '점 <span class="score-delta ' + dcls + '">' + dtext + '</span></div>'
        + '</div>';
    }).join("");
    box.classList.remove("hidden");
  }
  function currentOmokResultRow() {
    var b = G.seats.black, w = G.seats.white;
    if ((!b || !w) && G.lastPlayers) { b = G.lastPlayers.black; w = G.lastPlayers.white; }
    if (!b || !w || b === w) return null;
    return {
      black: b,
      white: w,
      winner: G.draw ? "draw" : (G.winner === BLACK ? "black" : "white"),
      game: "omok",
      created_at: G.resultAt || new Date().toISOString()
    };
  }
  function rankLookup(stats) {
    var ranked = stats.filter(function (st) { return st.games >= RANK_MIN_GAMES; })
      .sort(function (a, b) { return b.score - a.score || b.rate - a.rate; });
    var map = {};
    ranked.forEach(function (st, i) { map[st.nick] = i + 1; });
    return map;
  }
  async function buildResultInfoAsync() {
    var thisGameSeq = G.gameSeq;
    resultCalcSeq = thisGameSeq;
    if (!isRealTwoPlayerGame() || !window.Db) return;
    var row = currentOmokResultRow();
    if (!row) return;
    try {
      var allGames = await Db.getGamesByType("omok");
      if (resultCalcSeq !== thisGameSeq || G.gameSeq !== thisGameSeq) return;
      var season = currentSeason();
      var resultTime = new Date(row.created_at).getTime();
      function sameCurrentGame(g) {
        if (!g || g.game && g.game !== "omok") return false;
        if (g.black !== row.black || g.white !== row.white || g.winner !== row.winner) return false;
        var gt = new Date(g.created_at).getTime();
        return isFinite(gt) && Math.abs(gt - resultTime) < 120000;
      }
      var seasonGames = (allGames || []).filter(function (g) { return gameInSeason(g, season) && !sameCurrentGame(g); });
      var priorGames = seasonGames.filter(function (g) { return new Date(g.created_at).getTime() < resultTime; });
      var afterGames = priorGames.concat([row]);
      var beforeStats = aggregate(priorGames);
      var afterStats = aggregate(afterGames);
      var beforeRank = rankLookup(beforeStats), afterRank = rankLookup(afterStats);
      function statOf(stats, nick) {
        for (var i = 0; i < stats.length; i++) if (stats[i].nick === nick) return stats[i];
        return { nick: nick, score: ELO_START, games: 0, rate: 0 };
      }
      function playerInfo(nick) {
        var before = statOf(beforeStats, nick), after = statOf(afterStats, nick);
        var br = beforeRank[nick] || null, ar = afterRank[nick] || null;
        return {
          nick: nick,
          score: after.score,
          delta: after.score - before.score,
          rankText: ar ? ar + "등" : "",
          rankMove: (br && ar && br !== ar) ? (br > ar ? 1 : -1) : 0
        };
      }
      var order = G.draw ? [row.black, row.white] : (row.winner === "black" ? [row.black, row.white] : [row.white, row.black]);
      G.resultInfo = { gameSeq: thisGameSeq, players: order.map(playerInfo) };
      renderWinResult();
      if (amHost || !netMode) { G.rev++; broadcastState(); }
    } catch (e) {}
  }

  // ---------- 타이머 ----------
  function startHostTimer() {
    stopHostTimer();
    if (!(amHost || !netMode)) return;
    hostTimerId = setInterval(function () {
      if (netMode && !amHost) return;
      if (isAlkFamily(curGame)) {
        if (!A.started || A.over || A.paused || !A.timerSec || !A.moveDeadline || Alkkagi.isMoving()) return;
        if (Date.now() >= A.moveDeadline) hostAlkTimeout();
        return;
      }
      if (!G.started || G.over || G.paused || !G.timerSec || !G.moveDeadline) return;
      if (Date.now() >= G.moveDeadline) {
        if (omokAI.on && G.turn === omokAI.color) cancelAiSearch();
        else clearProHint(true);
        G.turn = (G.turn === BLACK) ? WHITE : BLACK;
        G.moveDeadline = Date.now() + G.timerSec * 1000;
        G.rev++;
        toast("시간 초과 — 차례가 넘어갑니다");
        broadcastState(); updateTurnUI(); render();
        aiTick();
      }
    }, 400);
  }
  function stopHostTimer() { if (hostTimerId) { clearInterval(hostTimerId); hostTimerId = null; } }
  function startDisplayTimer() {
    if (dispTimerId) clearInterval(dispTimerId);
    dispTimerId = setInterval(function () { updateTimerUI(); updateAlkTimerUI(); }, 250);
    updateTimerUI();
    updateAlkTimerUI();
  }
  function updateTimerUI() {
    var box = $("timer-box"); if (!box) return;
    if (G.paused) { box.textContent = G.manualPaused ? "⏸ 일시정지" : "⏸ 대기"; box.classList.remove("urgent"); lastWarnSec = -1; return; }
    if (!G.timerSec || G.over || !G.moveDeadline) { box.textContent = "∞"; box.classList.remove("urgent"); lastWarnSec = -1; return; }
    var remain = Math.max(0, Math.ceil((G.moveDeadline - Date.now()) / 1000));
    var m = Math.floor(remain / 60), s = remain % 60;
    box.textContent = (m > 0 ? m + ":" + (s < 10 ? "0" + s : s) : s + "초");
    box.classList.toggle("urgent", remain <= 5);
    var onTurnNick = G.seats[colorName(G.turn)];
    var myTurn = !!onTurnNick && onTurnNick === me.nick;
    if (myTurn && remain >= 1 && remain <= 5) {
      if (remain !== lastWarnSec) { if (isOmokFamily(curGame)) playSample(warnBuffer); lastWarnSec = remain; }
    } else {
      lastWarnSec = -1;
    }
  }
  function setTimer(sec) {
    G.timerSec = sec;
    if (G.paused) {
      G.pausedRemainMs = sec ? sec * 1000 : null;
      G.moveDeadline = null;
    } else {
      G.moveDeadline = (sec && G.started && !G.over) ? Date.now() + sec * 1000 : null;
    }
    G.rev++;
    syncTimerChips();
    syncPauseButton();
    if (amHost || !netMode) broadcastState();
    updateTimerUI();
  }
  function hostAlkTimeout() {
    if (!(amHost || !netMode) || !A.started || A.over || A.paused || Alkkagi.isMoving()) return;
    var timedOutTurn = A.turn;
    A.turn = A.turn === "b" ? "w" : "b";
    A.mapObjects = Alkkagi.advanceMapTurn((A.seq + 1) + ":timeout:" + timedOutTurn, A.mapObjects);
    Alkkagi.setMapState(A.mapId, A.mapObjects);
    if (A.mode === "territory" && A.remain) {
      var stones = Alkkagi.getStones().filter(function (stone) { return !stone.active; });
      A.remain[timedOutTurn] = Math.max(0, A.remain[timedOutTurn] - 1);
      A.over = A.remain.b === 0 && A.remain.w === 0;
      A.started = !A.over;
      if (A.over) {
        A.score = territoryScoreOf(stones);
        A.winner = A.score.b + TERR_KOMI > A.score.w ? "b" : "w";
        A.winChatText = alkWinChatText(A.winner);
      }
      Alkkagi.setStones(stones);
      if (!A.over) Alkkagi.spawnActive(A.turn);
    }
    A.moveDeadline = A.started && A.timerSec ? Date.now() + A.timerSec * 1000 : null;
    A.pausedRemainMs = null;
    A.seq++;
    Alkkagi.setMeta(A.turn, A.seats, A.started, A.over, A.winner);
    if (A.over && !alkSolo) recordAlkResult();
    broadcastAlk(); renderAlkUI(); updateAlkTimerUI();
    toast("시간 초과 — 차례가 넘어갑니다");
  }
  function updateAlkTimerUI() {
    var box = $("alk-timer-box"); if (!box) return;
    if (A.paused) { box.textContent = "⏸ 대기"; box.classList.remove("urgent"); lastAlkWarnSec = -1; return; }
    if (!A.timerSec || A.over || !A.moveDeadline) {
      box.textContent = A.started && window.Alkkagi && Alkkagi.isMoving() ? "…" : "∞";
      box.classList.remove("urgent"); lastAlkWarnSec = -1; return;
    }
    var remain = Math.max(0, Math.ceil((A.moveDeadline - Date.now()) / 1000));
    var warningAt = A.timerSec <= 10 ? 2 : 5;
    box.textContent = remain + "초";
    box.classList.toggle("urgent", remain <= warningAt);
    var onTurnNick = A.turn === "b" ? A.seats.black : A.seats.white;
    var myTurn = !!onTurnNick && onTurnNick === me.nick && isAlkFamily(curGame);
    if (myTurn && remain >= 1 && remain <= warningAt) {
      if (remain !== lastAlkWarnSec) { playSample(warnBuffer); lastAlkWarnSec = remain; }
    } else {
      lastAlkWarnSec = -1;
    }
  }
  function setAlkTimer(sec) {
    sec = Number(sec);
    if ([0, 5, 10, 20, 30].indexOf(sec) < 0) return;
    A.timerSec = sec;
    if (A.paused) {
      A.pausedRemainMs = sec ? sec * 1000 : null;
      A.moveDeadline = null;
    } else {
      A.moveDeadline = sec && A.started && !A.over && !Alkkagi.isMoving() ? Date.now() + sec * 1000 : null;
    }
    A.seq++;
    syncTimerChips();
    if (netMode && amHost) {
      Net.send({
        t: "alk_timer", by: me.nick, sec: A.timerSec, seq: A.seq,
        moveRemainMs: A.moveDeadline ? Math.max(0, A.moveDeadline - Date.now()) : null
      });
    }
    updateAlkTimerUI();
  }
  function applyAlkTimerMessage(msg) {
    if (!msg || (typeof msg.seq === "number" && msg.seq < A.seq)) return;
    var sec = Number(msg.sec);
    if ([0, 5, 10, 20, 30].indexOf(sec) < 0) return;
    A.timerSec = sec;
    A.seq = Math.max(A.seq, Number(msg.seq) || 0);
    A.moveDeadline = typeof msg.moveRemainMs === "number"
      ? Date.now() + msg.moveRemainMs
      : (sec && A.started && !A.over && !A.paused && !Alkkagi.isMoving() ? Date.now() + sec * 1000 : null);
    if (A.paused) A.pausedRemainMs = sec ? sec * 1000 : null;
    syncTimerChips();
    updateAlkTimerUI();
  }
  function syncTimerChips() {
    var chips = document.querySelectorAll("#timer-options .radio-chip");
    for (var i = 0; i < chips.length; i++) chips[i].classList.toggle("active", parseInt(chips[i].getAttribute("data-sec"), 10) === G.timerSec);
    var alkChips = document.querySelectorAll("#alk-timer-options .radio-chip");
    for (var j = 0; j < alkChips.length; j++) alkChips[j].classList.toggle("active", parseInt(alkChips[j].getAttribute("data-sec"), 10) === A.timerSec);
  }
  function syncPauseButton() {
    var btn = $("pause-toggle"); if (!btn) return;
    btn.textContent = G.manualPaused ? "재개" : "일시정지";
    btn.classList.toggle("active", !!G.manualPaused);
    btn.disabled = !G.started || G.over;
  }
  function canSetTimer() { return !netMode || amHost || me.isAdmin; }
  function requestSetTimer(sec, game) {
    if (game === "alk") {
      if (!netMode || amHost) { setAlkTimer(sec); return; }
      if (me.isAdmin) {
        A.timerSec = sec; syncTimerChips(); updateAlkTimerUI();
        Net.send({ t: "alk_set_timer", by: me.nick, sec: sec });
        return;
      }
      toast("방장이나 관리자만 시간을 바꿀 수 있어요");
      return;
    }
    if (!netMode || amHost) { setTimer(sec); return; }
    if (me.isAdmin) { G.timerSec = sec; syncTimerChips(); updateTimerUI(); Net.send({ t: "set_timer", by: me.nick, sec: sec }); return; }
    toast("방장이나 관리자만 시간을 바꿀 수 있어요");
  }
  function setManualPause(paused) {
    if (!G.started || G.over) { if (paused) toast("진행 중인 대국에서만 일시정지할 수 있어요"); syncPauseButton(); return; }
    if (G.manualPaused === !!paused) { syncPauseButton(); return; }
    G.manualPaused = !!paused;
    G.rev++;
    applyPause();
    if (amHost || !netMode) broadcastState();
    updateTimerUI();
  }
  function requestTogglePause() {
    if (!canSetTimer()) { toast("방장이나 관리자만 일시정지할 수 있어요"); return; }
    var next = !G.manualPaused;
    if (!netMode || amHost) { setManualPause(next); return; }
    if (me.isAdmin) { Net.send({ t: "toggle_pause", by: me.nick, paused: next }); return; }
  }
  function openTimerSettings(game) {
    var alk = game === "alk";
    $("timer-options").classList.toggle("hidden", alk);
    $("alk-timer-options").classList.toggle("hidden", !alk);
    $("pause-toggle").classList.toggle("hidden", alk);
    syncTimerChips(); syncPauseButton(); openModal("settings-modal");
  }

  // ---------- 이름/자리/차례 ----------
  function seatName(which) { return G.seats[which] || null; }
  var scoresRefreshT = null, scoresPend = {};
  function scheduleScoresRefresh(game) {
    if (game) {
      if (rankableGames().indexOf(game) < 0) return;
      scoresPend[game] = 1;
    }
    else {
      scoresPend = {};
      rankableGames().forEach(function (id) { scoresPend[id] = 1; });
    }
    if (scoresRefreshT) return;
    scoresRefreshT = setTimeout(function () {
      scoresRefreshT = null;
      var types = Object.keys(scoresPend); scoresPend = {};
      types.forEach(function (t) { refreshScores(t); });
    }, 700);
  }
  function refreshScores(only) {
    if (!window.Db) return;
    var s = currentSeason();
    var rankedGames = rankableGames();
    (only && rankedGames.indexOf(only) >= 0 ? [only] : (only ? [] : rankedGames)).forEach(function (game) {
      Db.getGamesByType(game).then(function (games) {
        var sg = games.filter(function (g) { return gameInSeason(g, s); });
        var m = {}; aggregate(sg).forEach(function (st) { m[st.nick] = st.score; });
        scoreMap[game] = m;
        if (isOmokFamily(game)) updateTurnUI();
        else if (isAlkFamily(game)) renderAlkUI();
      }).catch(function () {});
    });
  }
  function chipNameHtml(nick, game) {
    if (!nick) return "탭해서 앉기";
    if (nick === AI_NICK) return esc(aiLevelName(G.aiLevel));
    var sc = scoreMap[game] && scoreMap[game][nick];
    return '<span class="nick-color-name" style="color:' + nickColor(nick) + '">' + esc(nick) + '</span>' +
      (sc != null ? ' <span class="chip-score">' + sc + '</span>' : '');
  }
  function updateTurnUI() {
    syncProHintState();
    var isBlack = G.turn === BLACK;
    $("name-black").innerHTML = chipNameHtml(seatName("black"), "omok");
    $("name-white").innerHTML = chipNameHtml(seatName("white"), "omok");
    $("chip-black").classList.toggle("active", isBlack && !G.over && G.started);
    $("chip-white").classList.toggle("active", !isBlack && !G.over && G.started);
    var seatedMe = (G.seats.black === me.nick || G.seats.white === me.nick);
    document.body.classList.toggle("is-player", seatedMe);
    var rb = $("resign-btn"); if (rb) rb.style.display = (seatedMe && G.started && !G.over) ? "" : "none";
    var db = $("draw-btn"); if (db) db.style.display = (seatedMe && G.started && !G.over && G.drawAskDone && isRealTwoPlayerGame()) ? "" : "none";
    renderPresenceUI();
    updateCenterButton();
  }
  function updateCenterButton() {
    var btn = $("center-btn"); if (!btn) return;
    var area = $("center-area"), aiBtn = $("ai-btn"), swapBtn = $("swap-btn"), levels = $("ai-levels");
    var bothFilled = G.seats.black && G.seats.white;
    var seatedMe = (!netMode || G.seats.black === me.nick || G.seats.white === me.nick || me.isAdmin);
    var iSit = (G.seats.black === me.nick || G.seats.white === me.nick);
    var canSwap = !!(netMode && !G.started && !G.over && bothFilled && iSit && G.seats.black !== AI_NICK && G.seats.white !== AI_NICK);
    if (levels) levels.classList.add("hidden");
    if (!G.started && !G.over && bothFilled && seatedMe) {
      btn.textContent = "대국 신청"; btn.dataset.act = "begin"; btn.classList.remove("hidden");
      if (swapBtn) swapBtn.classList.toggle("hidden", !canSwap);
      if (aiBtn) aiBtn.classList.add("hidden");
      if (area) area.classList.remove("hidden");
    } else if (!G.started && !G.over && iSit && !bothFilled) {
      btn.textContent = "혼자 두기"; btn.dataset.act = "solo"; btn.classList.remove("hidden");
      if (swapBtn) swapBtn.classList.add("hidden");
      if (aiBtn) aiBtn.classList.remove("hidden");
      if (area) area.classList.remove("hidden");
    } else {
      if (swapBtn) swapBtn.classList.add("hidden");
      if (area) area.classList.add("hidden");
    }
  }
  function renderPresenceUI() {
    updateOnlineCounts();
    (window.GameCatalog ? GameCatalog.families() : ["omok", "alk"]).forEach(renderGameOnline);
  }
  function renderGameOnline(game) {
    var ui = gameUi(game);
    var box = $(ui.onlineListId);
    var num = $(ui.onlineNumId);
    var here = (game === activeFamily()) ? (netMode ? displayRoster.slice() : [{ nick: me.nick, joinTs: 0 }]) : [];
    here.sort(function (a, b) { return (a.joinTs || 0) - (b.joinTs || 0); });
    if (num) num.textContent = here.length;
    if (!box) return;
    box.innerHTML = here.map(function (m) {
      var tag;
      if (isOmokFamily(game)) {
        var role = m.nick === G.seats.black ? "흑" : m.nick === G.seats.white ? "백" : "";
        tag = role ? '<span class="ol-tag ' + (role === "흑" ? "b" : "w") + '">' + role + '</span>' : "";
      } else if (isAlkFamily(game)) {
        var arole = m.nick === A.seats.black ? "흑" : m.nick === A.seats.white ? "백" : "";
        tag = arole ? '<span class="ol-tag ' + (arole === "흑" ? "b" : "w") + '">' + arole + '</span>' : "";
      } else {
        tag = "";
      }
      var meMark = (m.nick === me.nick) ? " (나)" : "";
      var crown = (netMode && !m.away && m.nick === hostNick) ? '<span class="ol-crown" title="방장">👑</span>' : "";
      var away = m.away ? '<span class="away-tag">자리비움</span>' : "";
      return '<div class="online-item' + (m.away ? ' away' : '') + '">' + tag + '<span style="color:' + nickColor(m.nick) + '">' + esc(m.nick) + esc(meMark) + '</span>' + crown + away + '</div>';
    }).join("");
  }
  // ---------- 참가자 목록 ----------
  function renderPlayersList() {
    var box = $("players-list"); if (!box) return;
    var hint = $("players-hint");
    var ctrl = activeController();
    if (ctrl && ctrl.renderPlayers) { ctrl.renderPlayers(box, hint); return; }
    if (hint) {
      hint.className = "players-hint host-only";
      hint.textContent = "이름 옆 버튼으로 흑·백·관전을 지정합니다.";
    }
    if (!netMode) { box.innerHTML = '<p class="players-hint">혼자 연습 중입니다. 친구가 링크로 들어오면 여기에 표시됩니다.</p>'; return; }
    var pseats = isAlkFamily(curGame) ? A.seats : G.seats;
    var html = "";
    displayRoster.slice().sort(function (a, b) { return (a.joinTs || 0) - (b.joinTs || 0); }).forEach(function (m) {
      var role = m.nick === pseats.black ? "흑" : m.nick === pseats.white ? "백" : "관전";
      var roleCls = role === "흑" ? "role-black" : role === "백" ? "role-white" : "role-spec";
      var hostMark = (!m.away && m.nick === hostNick) ? ' <span class="mini-host">방장</span>' : "";
      var meMark = (m.nick === me.nick) ? ' <span class="mini-me">나</span>' : "";
      var awayMark = m.away ? ' <span class="mini-away">자리비움</span>' : "";
      html += '<div class="prow' + (m.away ? ' away' : '') + '"><span class="pname"><span class="rtag ' + roleCls + '">' + role + '</span><span style="color:' + nickColor(m.nick) + '">' + esc(m.nick) + '</span>' + hostMark + meMark + awayMark + '</span>';
      if (me.isAdmin && !m.away) {
        html += '<span class="passign">';
        html += '<button class="pbtn" data-seat="black" data-nick="' + esc(m.nick) + '">흑</button>';
        html += '<button class="pbtn" data-seat="white" data-nick="' + esc(m.nick) + '">백</button>';
        html += '<button class="pbtn" data-seat="spec" data-nick="' + esc(m.nick) + '">관전</button>';
        html += '</span>';
      }
      html += '</div>';
    });
    box.innerHTML = html;
    if (me.isAdmin) {
      var btns = box.querySelectorAll(".pbtn");
      for (var i = 0; i < btns.length; i++) btns[i].addEventListener("click", function () {
        var nk = this.getAttribute("data-nick"), st = this.getAttribute("data-seat");
        if (isAlkFamily(curGame)) requestAlkSeat(nk, st); else requestSeat(nk, st);
      });
    }
  }
  function requestSeat(nick, seat) {
    if (!netMode) return;
    Net.send({ t: "seat", by: me.nick, nick: nick, seat: seat });
  }
  function hostApplySeat(by, nick, seat) {
    if (netMode && !amHost) return;
    var isAdminReq = (by === ADMIN);
    var selfReq = (by === nick);
    if (!isAdminReq && !selfReq) return;
    if (seat === "black" || seat === "white") {
      var occ = G.seats[seat];
      var takingAi = (occ === AI_NICK && (!G.started || G.over));
      if (occ && occ !== nick && !isAdminReq && !takingAi) return;
    }
    var oldSeats = { black: G.seats.black, white: G.seats.white };
    if (G.seats.black === nick) G.seats.black = null;
    if (G.seats.white === nick) G.seats.white = null;
    if (seat === "black") G.seats.black = nick;
    else if (seat === "white") G.seats.white = nick;
    if (G.seats.black !== AI_NICK && G.seats.white !== AI_NICK) { omokAI.on = false; G.aiLevel = null; }
    hostAfterSeatChange(oldSeats, isAdminReq ? "admin" : "self");
  }
  function hostAfterSeatChange(oldSeats, cause) {
    function gone(n) { return n && G.seats.black !== n && G.seats.white !== n; }
    var blackGone = gone(oldSeats.black), whiteGone = gone(oldSeats.white);
    var someoneLeft = blackGone || whiteGone;
    if (someoneLeft && G.started && !G.over && cause !== "admin") {
      if (blackGone && !whiteGone && oldSeats.white) forfeitGame(oldSeats, WHITE);
      else if (whiteGone && !blackGone && oldSeats.black) forfeitGame(oldSeats, BLACK);
    }
    if (someoneLeft && (G.started || G.over)) { resetToWaiting(); return; }
    G.rev++;
    broadcastState();
    renderPlayersList(); updateTurnUI(); render(); updateCenterButton();
  }

  function presenceAgeLabel(timestamp) {
    if (!timestamp) return "동기화 대기 중";
    var seconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
    if (seconds < 2) return "방금 동기화";
    if (seconds < 60) return seconds + "초 전 동기화";
    var minutes = Math.floor(seconds / 60);
    if (minutes < 60) return minutes + "분 전 동기화";
    return Math.floor(minutes / 60) + "시간 전 동기화";
  }
  function presenceClock(timestamp) {
    if (!timestamp) return "";
    var date = new Date(timestamp);
    return String(date.getHours()).padStart(2, "0") + ":" +
      String(date.getMinutes()).padStart(2, "0") + ":" +
      String(date.getSeconds()).padStart(2, "0");
  }
  function presenceStatusView() {
    if (lobbyConnectionStatus === "LOCAL") {
      return { label: "로컬 모드", className: "is-local" };
    }
    if (lobbyConnectionStatus === "SUBSCRIBED" && !lobbyPresenceStale) {
      return { label: "정상 연결", className: "is-online" };
    }
    if (lobbyConnectionStatus === "CHANNEL_ERROR" || lobbyConnectionStatus === "TIMED_OUT" ||
        lobbyConnectionStatus === "CLOSED") {
      return { label: "연결 끊김", className: "is-off" };
    }
    return { label: lobbyPresenceStale && lobbyRoster.length ? "명단 다시 확인 중" : "연결 중", className: "is-connecting" };
  }
  function presenceTrackLabel(diagnostics) {
    var status = diagnostics && diagnostics.lastTrackStatus;
    if (status === "ok") return "접속 등록 정상";
    if (status === "sending") return "접속 등록 중";
    if (!status || status === "idle") return "접속 등록 대기";
    return "접속 등록 재시도 중";
  }
  function renderPresenceMonitor() {
    var modal = $("presence-monitor-modal");
    if (!modal || !me.isAdmin) return;
    var diagnostics = window.Net && Net.lobbyDiagnostics ? Net.lobbyDiagnostics() : {};
    var status = presenceStatusView();
    var dot = $("presence-monitor-dot");
    if (dot) dot.className = "presence-monitor-dot " + status.className;
    if ($("presence-monitor-status")) $("presence-monitor-status").textContent = status.label;

    var heartbeatLabel = "하트비트 대기";
    if (realtimeHeartbeat.status === "ok") {
      heartbeatLabel = realtimeHeartbeat.latency == null ? "하트비트 정상" : "하트비트 " + realtimeHeartbeat.latency + "ms";
    } else if (realtimeHeartbeat.status === "sent") heartbeatLabel = "하트비트 응답 대기";
    else if (realtimeHeartbeat.status === "timeout" || realtimeHeartbeat.status === "disconnected" ||
        realtimeHeartbeat.status === "error") heartbeatLabel = "하트비트 이상";
    if ($("presence-monitor-detail")) {
      $("presence-monitor-detail").textContent =
        presenceAgeLabel(lobbyPresenceLastSyncAt || diagnostics.lastSyncAt) + " · " +
        heartbeatLabel + " · " + presenceTrackLabel(diagnostics);
    }

    var sessions = 0, lobbyCount = 0, roomCount = 0;
    lobbyRoster.forEach(function (member) {
      var memberSessions = Math.max(1, Math.floor(Number(member && member.presenceCount) || 0));
      var viewings = member && Array.isArray(member.presenceViewings) && member.presenceViewings.length
        ? member.presenceViewings
        : [member && member.viewing || ""];
      sessions += memberSessions;
      for (var i = 0; i < memberSessions; i++) {
        if (viewings[i]) roomCount++;
        else lobbyCount++;
      }
    });
    if ($("presence-monitor-users")) $("presence-monitor-users").textContent = lobbyMode ? lobbyRoster.length : 1;
    if ($("presence-monitor-sessions")) $("presence-monitor-sessions").textContent = lobbyMode ? sessions : 1;
    if ($("presence-monitor-lobby")) $("presence-monitor-lobby").textContent = lobbyMode ? lobbyCount : 1;
    if ($("presence-monitor-rooms")) $("presence-monitor-rooms").textContent = lobbyMode ? roomCount : 0;

    var warning = $("presence-monitor-warning");
    var visibleRows = document.querySelectorAll("#lobby-online-list .online-item").length;
    var mismatch = lobbyMode && !lobbyPresenceStale && visibleRows !== lobbyRoster.length;
    var trackFailed = diagnostics.lastTrackStatus && diagnostics.lastTrackStatus !== "ok" &&
      diagnostics.lastTrackStatus !== "sending" && diagnostics.lastTrackStatus !== "idle";
    if (warning) {
      var warningText = lobbyPresenceStale
        ? "현재 명단은 마지막 정상 동기화 기준입니다."
        : mismatch
          ? "로비 화면의 숫자와 실시간 원본 명단이 달라 다시 그리는 중입니다."
          : trackFailed
            ? "내 접속 등록을 다시 시도하고 있습니다."
            : "";
      warning.textContent = warningText;
      warning.classList.toggle("hidden", !warningText);
    }

    var list = $("presence-monitor-list");
    if (list) {
      var people = lobbyMode ? lobbyRoster.slice() : [{ nick: me.nick, joinTs: 0, presenceCount: 1 }];
      people.sort(function (a, b) { return (a.joinTs || 0) - (b.joinTs || 0); });
      list.innerHTML = people.length ? people.map(function (member) {
        var location = lobbyPresenceLocation(member);
        var memberSessions = Math.max(1, Math.floor(Number(member.presenceCount) || 0));
        var inRoom = !!member.viewing || (Array.isArray(member.presenceViewings) &&
          member.presenceViewings.some(function (viewing) { return !!viewing; }));
        return '<div class="presence-monitor-person" role="listitem">' +
          '<span class="presence-monitor-person-dot' + (inRoom ? " in-room" : "") + '" aria-hidden="true"></span>' +
          '<div class="presence-monitor-person-copy"><b style="color:' + nickColor(member.nick) + '">' +
          esc(member.nick) + (member.nick === me.nick ? " (나)" : "") + '</b><small>' +
          esc(location) + '</small></div><span class="presence-monitor-session">' +
          memberSessions + '개 연결</span></div>';
      }).join("") : '<p class="presence-monitor-empty">현재 확인된 접속자가 없어요.</p>';
    }

    var events = $("presence-monitor-events");
    if (events) {
      events.innerHTML = lobbyPresenceEvents.length ? lobbyPresenceEvents.map(function (entry) {
        var text = entry.type === "join" ? entry.nick + "님 접속 · " + entry.detail
          : entry.type === "leave" ? entry.nick + "님 접속 종료"
          : entry.type === "move" ? entry.nick + "님 이동 · " + entry.detail
          : entry.nick + "님 연결 변경 · " + entry.detail;
        return '<div class="presence-monitor-event"><span>' + esc(text) + '</span><time>' +
          presenceClock(entry.at) + '</time></div>';
      }).join("") : '<p class="presence-monitor-empty">아직 기록된 변화가 없어요.</p>';
    }

    var reconnect = $("presence-monitor-reconnect");
    if (reconnect) reconnect.disabled = lobbyConnectionStatus === "CONNECTING";
  }
  function startPresenceMonitorTicker() {
    if (presenceMonitorTicker) clearInterval(presenceMonitorTicker);
    presenceMonitorTicker = setInterval(function () {
      var modal = $("presence-monitor-modal");
      if (!modal || modal.classList.contains("hidden")) {
        clearInterval(presenceMonitorTicker);
        presenceMonitorTicker = null;
        return;
      }
      renderPresenceMonitor();
    }, 1000);
  }
  function openPresenceMonitor() {
    if (!me.isAdmin) return;
    openModal("presence-monitor-modal");
    renderPresenceMonitor();
    startPresenceMonitorTicker();
  }
  function reconnectLobbyPresence() {
    if (!me.isAdmin || !window.Net) return;
    var button = $("presence-monitor-reconnect");
    if (button) button.disabled = true;
    var diagnostics = Net.lobbyDiagnostics ? Net.lobbyDiagnostics() : {};
    if (diagnostics.ready && Net.retryLobbyPresence) {
      Promise.resolve(Net.retryLobbyPresence()).then(function () {
        renderPresenceMonitor();
      });
    } else if (Net.resyncLobby) {
      lobbyPresenceStale = true;
      lobbyConnectionStatus = "CONNECTING";
      updateOnlineCounts();
      renderLobbyOnline();
      Net.resyncLobby();
    }
    setTimeout(function () {
      if (button) button.disabled = false;
      renderPresenceMonitor();
    }, 1200);
  }

  // ---------- 관리자 ----------
  async function openAdmin() {
    if (!me.isAdmin) return;
    await MemberAdmin.open({ db: Db, toast: toast });
  }

  var activityLogs = [], activityFilter = "all";
  function activityCategory(type) {
    return type === "login" || type === "logout" ? "access" : "room";
  }
  function activityPad(value) { return String(value).padStart(2, "0"); }
  function activityDayInfo(value) {
    var date = new Date(value);
    if (isNaN(date.getTime())) return { key: "unknown", label: "날짜 없음" };
    var now = new Date();
    var yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    var key = date.getFullYear() + "-" + activityPad(date.getMonth() + 1) + "-" + activityPad(date.getDate());
    var sameToday = date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate();
    var sameYesterday = date.getFullYear() === yesterday.getFullYear() && date.getMonth() === yesterday.getMonth() && date.getDate() === yesterday.getDate();
    var label = (date.getFullYear() !== now.getFullYear() ? date.getFullYear() + "년 " : "") + (date.getMonth() + 1) + "월 " + date.getDate() + "일";
    if (sameToday) label = "오늘 · " + label;
    else if (sameYesterday) label = "어제 · " + label;
    return { key: key, label: label };
  }
  function activityTime(value) {
    var date = new Date(value);
    if (isNaN(date.getTime())) return "—";
    return activityPad(date.getHours()) + ":" + activityPad(date.getMinutes());
  }
  function activityVerb(type) {
    return type === "login" ? "로그인"
      : type === "logout" ? "로그아웃"
      : type === "room_create" ? "방 생성"
      : "방에서 나감";
  }
  function activityIcon(type) {
    return type === "login" ? "↳"
      : type === "logout" ? "↰"
      : type === "room_create" ? "+"
      : "↗";
  }
  function activityDetail(log) {
    if (activityCategory(log.type) !== "room") return "";
    var parts = [];
    if (log.game) parts.push(gameName(log.game));
    if (log.roomName) parts.push(log.roomName);
    return parts.join(" · ");
  }
  function renderActivityLogs() {
    var box = $("activity-log-list"); if (!box) return;
    var rows = activityLogs.filter(function (log) {
      return activityFilter === "all" || activityCategory(log.type) === activityFilter;
    });
    if (!rows.length) {
      box.innerHTML = '<p class="activity-log-empty">표시할 기록이 없어요.</p>';
      return;
    }
    var html = "", previousDay = null;
    rows.forEach(function (log) {
      var day = activityDayInfo(log.createdAt);
      if (day.key !== previousDay) {
        html += '<div class="activity-log-date">' + esc(day.label) + '</div>';
        previousDay = day.key;
      }
      var category = activityCategory(log.type);
      var detail = activityDetail(log);
      html += '<div class="activity-log-row">'
        + '<span class="activity-log-icon ' + (category === "room" ? "room" : "") + '" aria-hidden="true">' + activityIcon(log.type) + '</span>'
        + '<div class="activity-log-copy"><p class="activity-log-main"><b>' + esc(log.nick) + '</b>님이 ' + activityVerb(log.type) + '</p>'
        + (detail ? '<p class="activity-log-detail">' + esc(detail) + '</p>' : "")
        + '</div><time class="activity-log-time">' + activityTime(log.createdAt) + '</time></div>';
    });
    box.innerHTML = html;
  }
  function setActivityFilter(filter) {
    activityFilter = filter === "access" || filter === "room" ? filter : "all";
    var buttons = document.querySelectorAll("#activity-log-filters [data-activity-filter]");
    for (var i = 0; i < buttons.length; i++) {
      var active = buttons[i].getAttribute("data-activity-filter") === activityFilter;
      buttons[i].classList.toggle("active", active);
      buttons[i].setAttribute("aria-pressed", active ? "true" : "false");
    }
    renderActivityLogs();
  }
  async function openActivityLog() {
    if (!me.isAdmin) return;
    activityLogs = [];
    activityFilter = "all";
    openModal("activity-log-modal");
    setActivityFilter("all");
    $("activity-log-list").innerHTML = '<p class="players-hint">기록을 불러오는 중…</p>';
    try {
      activityLogs = window.Db && Db.getActivityLogs ? await withTimeout(Db.getActivityLogs(200), 8000) : [];
      renderActivityLogs();
    } catch (e) {
      $("activity-log-list").innerHTML = '<p class="activity-log-empty">기록을 불러오지 못했어요.</p>';
    }
  }

  // ---------- 버그·의견 접수 ----------
  var feedbackPosts = [], feedbackBadgeSeq = 0, feedbackListSeq = 0;
  function setFeedbackBadge(count) {
    var badge = $("feedback-badge"), button = $("lobby-feedback-btn");
    if (!badge || !button) return;
    count = me.isAdmin ? Math.max(0, Number(count) || 0) : 0;
    badge.textContent = count > 99 ? "99+" : String(count);
    badge.setAttribute("aria-label", "미완료 접수 " + count + "건");
    badge.classList.toggle("hidden", count < 1);
    button.classList.toggle("has-new", count > 0);
    if ($("lobby-menu-btn")) $("lobby-menu-btn").classList.toggle("has-new", count > 0);
  }
  async function refreshFeedbackBadge() {
    var seq = ++feedbackBadgeSeq;
    if (!me.isAdmin || !window.Db || !Db.getFeedbackPosts) { setFeedbackBadge(0); return; }
    try {
      var posts = await withTimeout(Db.getFeedbackPosts(500), 8000);
      if (seq !== feedbackBadgeSeq) return;
      setFeedbackBadge(posts.filter(function (post) { return !post.completed; }).length);
    } catch (e) {
      if (seq === feedbackBadgeSeq) setFeedbackBadge(0);
    }
  }
  function feedbackDate(value) {
    var day = activityDayInfo(value);
    return day.label + " " + activityTime(value);
  }
  function renderFeedbackList() {
    var box = $("feedback-list"); if (!box) return;
    var openCount = feedbackPosts.filter(function (post) { return !post.completed; }).length;
    if ($("feedback-open-summary")) $("feedback-open-summary").textContent = "미완료 " + openCount + "건";
    setFeedbackBadge(openCount);
    if (!feedbackPosts.length) {
      box.innerHTML = '<p class="feedback-empty">아직 접수된 글이 없어요.</p>';
      return;
    }
    box.innerHTML = feedbackPosts.map(function (post) {
      var doneComment = post.completed && post.completedComment
        ? '<div class="feedback-complete-comment"><span>완료 코멘트</span><p>' + esc(post.completedComment) + '</p></div>'
        : "";
      return '<details class="feedback-item ' + (post.completed ? "completed" : "") + '">'
        + '<summary class="feedback-item-summary">'
        + '<div class="feedback-item-head"><strong class="feedback-item-title">' + esc(post.title) + '</strong>'
        + '<span class="feedback-item-side"><span class="feedback-state">' + (post.completed ? "완료" : "신규") + '</span>'
        + '<span class="feedback-expand-icon" aria-hidden="true"></span></span></div>'
        + '<p class="feedback-meta">' + esc(post.nick) + ' · ' + esc(feedbackDate(post.createdAt)) + '</p>'
        + '</summary>'
        + '<div class="feedback-item-detail"><p class="feedback-content">' + esc(post.body) + '</p>'
        + doneComment
        + (post.completed
          ? '<button class="feedback-done-btn" type="button" disabled>완료됨</button>'
          : '<button class="feedback-done-btn" type="button" data-feedback-open-complete="' + esc(post.id) + '">완료 표시</button>'
            + '<div class="feedback-complete-compose hidden" data-feedback-complete-box="' + esc(post.id) + '">'
            + '<label for="feedback-comment-' + esc(post.id) + '">완료 코멘트</label>'
            + '<textarea id="feedback-comment-' + esc(post.id) + '" data-feedback-comment maxlength="500" rows="3" placeholder="처리 내용이나 전달할 말을 적어주세요"></textarea>'
            + '<div class="feedback-complete-actions">'
            + '<button class="feedback-complete-cancel" type="button" data-feedback-complete-cancel="' + esc(post.id) + '">취소</button>'
            + '<button class="feedback-done-btn" type="button" data-feedback-done="' + esc(post.id) + '">완료 알림 보내기</button>'
            + '</div></div>') + '</div>'
        + '</details>';
    }).join("");
    var openButtons = box.querySelectorAll("[data-feedback-open-complete]");
    for (var o = 0; o < openButtons.length; o++) openButtons[o].addEventListener("click", function () {
      var id = this.getAttribute("data-feedback-open-complete");
      var item = this.closest ? this.closest(".feedback-item") : null;
      var compose = item && item.querySelector("[data-feedback-complete-box]");
      if (!compose) return;
      compose.classList.remove("hidden");
      this.classList.add("hidden");
      if (item) item.open = true;
      var input = compose.querySelector("textarea[data-feedback-comment]");
      setTimeout(function () { if (input) input.focus(); }, 0);
    });
    var cancelButtons = box.querySelectorAll("[data-feedback-complete-cancel]");
    for (var c = 0; c < cancelButtons.length; c++) cancelButtons[c].addEventListener("click", function () {
      var item = this.closest ? this.closest(".feedback-item") : null;
      var compose = item && item.querySelector("[data-feedback-complete-box]");
      var open = item && item.querySelector("[data-feedback-open-complete]");
      if (compose) {
        var input = compose.querySelector("textarea[data-feedback-comment]");
        if (input) input.value = "";
        compose.classList.add("hidden");
      }
      if (open) open.classList.remove("hidden");
    });
    var buttons = box.querySelectorAll("[data-feedback-done]");
    for (var i = 0; i < buttons.length; i++) buttons[i].addEventListener("click", function () {
      completeFeedbackPost(this.getAttribute("data-feedback-done"), this);
    });
  }
  async function loadFeedbackList() {
    if (!me.isAdmin || !window.Db || !Db.getFeedbackPosts) return;
    var seq = ++feedbackListSeq;
    if ($("feedback-list")) $("feedback-list").innerHTML = '<p class="feedback-empty">접수 내역을 불러오는 중…</p>';
    try {
      var posts = await withTimeout(Db.getFeedbackPosts(500), 8000);
      if (seq !== feedbackListSeq) return;
      feedbackPosts = posts.slice().sort(function (a, b) {
        if (!!a.completed !== !!b.completed) return a.completed ? 1 : -1;
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      });
      renderFeedbackList();
    } catch (e) {
      if (seq === feedbackListSeq && $("feedback-list")) {
        $("feedback-list").innerHTML = '<p class="feedback-empty">접수 내역을 불러오지 못했어요.</p>';
      }
    }
  }
  function openFeedbackModal() {
    $("menu-modal").classList.add("hidden");
    if ($("feedback-status")) {
      $("feedback-status").textContent = "";
      $("feedback-status").classList.remove("error");
    }
    if ($("feedback-modal-title")) {
      $("feedback-modal-title").textContent = me.isAdmin ? "버그·의견 접수함" : "버그·좋은 의견";
    }
    openModal("feedback-modal");
    if (me.isAdmin) loadFeedbackList();
    else setTimeout(function () { if ($("feedback-title")) $("feedback-title").focus(); }, 0);
  }
  async function submitFeedbackForm() {
    var title = $("feedback-title").value.trim().slice(0, 80);
    var body = $("feedback-body").value.trim().slice(0, 1500);
    var status = $("feedback-status"), button = $("feedback-send-btn");
    status.classList.remove("error");
    if (!title || !body) {
      status.textContent = "제목과 내용을 모두 입력해 주세요.";
      status.classList.add("error");
      (!title ? $("feedback-title") : $("feedback-body")).focus();
      return;
    }
    if (!window.Db || !Db.submitFeedback) {
      status.textContent = "지금은 발송할 수 없어요. 잠시 후 다시 시도해 주세요.";
      status.classList.add("error");
      return;
    }
    button.disabled = true;
    button.textContent = "발송 중…";
    status.textContent = "";
    try {
      var result = await withTimeout(Db.submitFeedback(me.nick, title, body), 8000);
      if (!result || !result.ok) throw new Error(result && result.reason || "send_failed");
      $("feedback-title").value = "";
      $("feedback-body").value = "";
      status.textContent = "접수됐어요. 고맙습니다.";
      toast("버그·의견을 접수했어요");
      if (lobbyMode) Net.sendLobby({ t: "feedback_new", id: result.id, nick: me.nick });
      if (me.isAdmin) loadFeedbackList();
    } catch (e) {
      status.textContent = "발송하지 못했어요. 잠시 후 다시 시도해 주세요.";
      status.classList.add("error");
    } finally {
      button.disabled = false;
      button.textContent = "발송";
    }
  }
  async function completeFeedbackPost(id, button) {
    if (!me.isAdmin || !window.Db || !Db.completeFeedback || !id) return;
    var compose = button.closest ? button.closest("[data-feedback-complete-box]") : null;
    var input = compose && compose.querySelector("textarea[data-feedback-comment]");
    var comment = input ? input.value.trim().slice(0, 500) : "";
    button.disabled = true;
    button.textContent = "처리 중…";
    if (input) input.disabled = true;
    try {
      var post = feedbackPosts.find(function (item) { return item.id === id; }) || null;
      var result = await withTimeout(Db.completeFeedback(me.nick, id, post, comment), 8000);
      if (!result || !result.ok) throw new Error(result && result.reason || "complete_failed");
      toast("완료로 표시했어요");
      if (lobbyMode) Net.sendLobby({ t: "feedback_updated", id: id });
      await loadFeedbackList();
    } catch (e) {
      toast("완료 처리하지 못했어요");
      button.disabled = false;
      button.textContent = "완료 알림 보내기";
      if (input) input.disabled = false;
    }
  }
  var FEEDBACK_COMPLETE_SEEN_KEY = "dongne_feedback_complete_seen_v1:";
  function feedbackCompleteSeenKey() {
    return FEEDBACK_COMPLETE_SEEN_KEY + String(me.nick || "");
  }
  function feedbackIdForClient(value) {
    value = String(value || "");
    return /^[a-zA-Z0-9_-]{8,80}$/.test(value) ? value : "";
  }
  function readFeedbackCompleteSeen() {
    try {
      var raw = JSON.parse(localStorage.getItem(feedbackCompleteSeenKey()) || "[]");
      return Array.isArray(raw) ? raw.filter(function (id) { return feedbackIdForClient(id); }) : [];
    } catch (e) {
      return [];
    }
  }
  function markFeedbackCompleteSeen(ids) {
    if (!ids || !ids.length) return;
    var map = Object.create(null), merged = readFeedbackCompleteSeen();
    merged.forEach(function (id) { map[id] = true; });
    ids.forEach(function (id) {
      id = feedbackIdForClient(id);
      if (id && !map[id]) { map[id] = true; merged.push(id); }
    });
    try { localStorage.setItem(feedbackCompleteSeenKey(), JSON.stringify(merged.slice(-300))); } catch (e) {}
  }
  function renderFeedbackCompleteNotice(items) {
    var list = $("feedback-complete-list");
    if (!list || !items || !items.length) return;
    list.innerHTML = items.map(function (item) {
      var doneDate = item.completedAt ? feedbackDate(item.completedAt) : "";
      return '<article class="feedback-complete-card">'
        + '<span class="feedback-complete-state">완료</span>'
        + '<h3 class="feedback-complete-title">' + esc(item.title) + '</h3>'
        + '<p class="feedback-complete-body">' + esc(item.body) + '</p>'
        + (item.comment ? '<div class="feedback-complete-comment"><span>완료 코멘트</span><p>' + esc(item.comment) + '</p></div>' : "")
        + (doneDate ? '<p class="feedback-complete-meta">처리일 · ' + esc(doneDate) + '</p>' : "")
        + '</article>';
    }).join("");
    openModal("feedback-complete-modal");
  }
  async function checkFeedbackCompletionNotices() {
    if (me.isAdmin || !window.Db || !Db.getFeedbackNotifications || !me.nick) return;
    try {
      var seen = readFeedbackCompleteSeen(), seenMap = Object.create(null);
      seen.forEach(function (id) { seenMap[id] = true; });
      var notices = await withTimeout(Db.getFeedbackNotifications(me.nick, 500), 8000);
      notices = (notices || []).filter(function (item) {
        return item && feedbackIdForClient(item.id) && !seenMap[item.id];
      }).sort(function (a, b) {
        return new Date(a.completedAt || 0).getTime() - new Date(b.completedAt || 0).getTime();
      });
      if (!notices.length) return;
      markFeedbackCompleteSeen(notices.map(function (item) { return item.id; }));
      renderFeedbackCompleteNotice(notices);
    } catch (e) {}
  }

  // ---------- 랭킹 ----------
  // ---------- 시즌(분기제) ----------
  var SEASON_EPOCH_KEY = 2026 * 4 + 2; // 2026년 3분기 = 시즌1
  // 랭킹 초기화 기준선: 이 시각 이전 대국은 랭킹 집계에서 제외(삭제 아님·보존). 기존 64판 초기화.
  var RANK_EPOCH = new Date("2026-07-12T16:00:00Z").getTime();
  function makeSeason(y, qi) {
    var start = new Date(y, qi * 3, 1).getTime(), end = new Date(y, qi * 3 + 3, 1).getTime();
    var key = y * 4 + qi;
    return { key: key, year: y, q: qi + 1, snum: key - SEASON_EPOCH_KEY + 1, start: start, end: end, label: y + "년 " + (qi + 1) + "분기", months: (qi * 3 + 1) + "~" + (qi * 3 + 3) + "월" };
  }
  function seasonOf(d) { var t = (d instanceof Date) ? d : new Date(d); return makeSeason(t.getFullYear(), Math.floor(t.getMonth() / 3)); }
  function currentSeason() { return seasonOf(new Date()); }
  function gameInSeason(g, s) { var t = new Date(g.created_at).getTime(); return t >= RANK_EPOCH && t >= s.start && t < s.end; }
  function seasonsFrom(games) {
    var set = {};
    games.forEach(function (g) { if (g.created_at && new Date(g.created_at).getTime() >= RANK_EPOCH) { var s = seasonOf(g.created_at); set[s.key] = s; } });
    var cur = currentSeason(); set[cur.key] = cur;
    return Object.keys(set).map(function (k) { return set[k]; }).sort(function (a, b) { return a.key - b.key; });
  }

  var rankGame = "omok", rankTab = "omok", rankSeasons = [], rankSeasonIdx = 0;
  var lobbyHoldemRankingCache = null;
  var lobbyHoldemRankingPending = false;
  var lobbyHoldemRankingRequestSeq = 0;
  function shownRankGame() { return rankGame === "all" ? rankTab : rankGame; }
  function rankTitle() { return rankGame === "all" ? "전체 랭킹" : (window.GameCatalog ? GameCatalog.rankName(rankGame) : (rankGame === "alk" ? "알까기 랭킹" : rankGame === "alk_terr" ? "점령전 랭킹" : "오목 랭킹")); }
  function renderRankInfo() {
    var list = $("rank-info-list"); if (!list) return;
    list.innerHTML = '<li>모두 <b>1000점</b>에서 시작해요.</li>'
      + '<li>이기면 오르고 지면 내려가요. 무승부는 아주 조금만 움직여요.</li>'
      + '<li><b>나보다 센 사람을 이기면 점수가 많이 올라요.</b> 나보다 약한 사람을 이기면 조금만 올라요.</li>'
      + '<li>반대로 <b>약한 사람에게 지면 많이 깎이고</b>, 센 사람에게 져도 조금만 깎여요.</li>'
      + '<li>이번 시즌에 <b>5판 이상</b> 두면 정식 순위에 올라가요. 5판이 안 되면 "배치 중"으로 표시돼요.</li>'
      + '<li>시즌은 <b>3개월마다</b> 새로 시작돼서, 그때 점수도 다시 1000점부터 시작해요.</li>';
  }
  async function openRank(game) {
    var ranks = rankableGames();
    var tabs = lobbyRankGames();
    rankGame = (game === "all" || ranks.indexOf(game) >= 0) ? game : "omok";
    lobbyHoldemRankingRequestSeq += 1;
    lobbyHoldemRankingCache = null;
    lobbyHoldemRankingPending = false;
    $("rank-modal").classList.remove("hidden");
    $("rank-detail").classList.add("hidden");
    $("rank-list").classList.remove("hidden");
    if ($("rank-tabs")) $("rank-tabs").classList.add("hidden");
    if ($("rank-season")) { $("rank-season").style.display = ""; $("rank-season").innerHTML = ""; }
    $("rank-title").textContent = rankTitle();
    $("rank-list").innerHTML = '<p class="players-hint">불러오는 중…</p>';
    if (rankGame === "all") {
      rankTab = tabs[0] || "holdem";
      renderRankTabs();
      $("rank-tabs").classList.remove("hidden");
      var initialTabs = $("rank-tabs").querySelectorAll(".rtab");
      for (var ti = 0; ti < initialTabs.length; ti++) {
        initialTabs[ti].classList.toggle(
          "active",
          initialTabs[ti].getAttribute("data-g") === rankTab
        );
      }
      if ($("rank-season")) $("rank-season").style.display = "none";
      if ($("rank-info-btn")) $("rank-info-btn").classList.add("hidden");
      loadLobbyHoldemRanking();
    }
    try {
      var accts;
      var all;
      if (rankGame === "all") {
        var overallData = await Promise.all([
          withTimeout(Db.listAccounts(), 8000),
          withTimeout(Db.getGames(), 8000)
        ]);
        accts = overallData[0];
        all = overallData[1];
      } else {
        accts = await withTimeout(Db.listAccounts(), 8000);
      }
      var accSet = {};
      accts.forEach(function (a) { accSet[a.nickname] = 1; });
      window.__accSet = accSet;
      if (rankGame === "all") {
        var byType = {};
        ranks.forEach(function (id) { byType[id] = []; });
        all.forEach(function (g) { var t = g.game || "omok"; if (byType[t]) byType[t].push(g); });
        window.__gamesAll = byType;
        window.__games = all;
      } else {
        window.__games = await withTimeout(Db.getGamesByType(rankGame), 8000);
        window.__gamesAll = null;
      }
      rankSeasons = seasonsFrom(window.__games);
      rankSeasonIdx = rankSeasons.length - 1;
      renderSeason();
    } catch (e) {
      if (!$("rank-modal").classList.contains("hidden") &&
          !(rankGame === "all" && rankTab === "holdem")) {
        $("rank-list").innerHTML = '<p class="players-hint">불러오지 못했어요. 잠시 후 다시 눌러 주세요.</p>';
      }
    }
  }
  function withTimeout(p, ms) {
    return Promise.race([
      Promise.resolve(p),
      new Promise(function (_res, rej) { setTimeout(function () { rej(new Error("timeout")); }, ms); })
    ]);
  }
  function computeSeasonRank(games, s) {
    var sg = (games || []).filter(function (g) { return gameInSeason(g, s); });
    var stats = aggregate(sg).filter(function (st) { return window.__accSet && window.__accSet[st.nick]; });
    var ranked = stats.filter(function (st) { return st.games >= RANK_MIN_GAMES; })
      .sort(function (a, b) { return b.score - a.score || b.rate - a.rate; });
    var provisional = stats.filter(function (st) { return st.games < RANK_MIN_GAMES; })
      .sort(function (a, b) { return b.score - a.score; });
    return { ranked: ranked, provisional: provisional };
  }
  function lobbyHoldemRankingVisible() {
    var modal = $("rank-modal");
    return !!modal && !modal.classList.contains("hidden") &&
      rankGame === "all" && rankTab === "holdem";
  }
  function renderLobbyHoldemRankingStatus(message) {
    var list = $("rank-list");
    if (!list) return;
    list.innerHTML = '<p class="players-hint">' + esc(message) + '</p>';
  }
  function bindLobbyHoldemRankingRows() {
    var list = $("rank-list");
    if (!list) return;
    var rows = list.querySelectorAll("[data-lobby-holdem-rank-nick]");
    for (var i = 0; i < rows.length; i++) {
      rows[i].addEventListener("click", function () {
        var targetNick = this.getAttribute("data-lobby-holdem-rank-nick");
        $("rank-modal").classList.add("hidden");
        openHoldemAssetRanking(targetNick);
      });
    }
  }
  function renderLobbyHoldemRanking(ranking) {
    ranking = ranking && typeof ranking === "object" ? ranking : {};
    var rows = (Array.isArray(ranking.rows) ? ranking.rows : [])
      .map(normalizeHoldemAssetRankingRow)
      .filter(Boolean);
    var viewer = normalizeHoldemAssetRankingRow(ranking.viewer);
    var totalPlayers = Math.max(rows.length, Math.floor(Number(ranking.totalPlayers) || 0));
    var minHands = Math.max(1, Math.floor(Number(ranking.minHands) || 5));
    var mineHtml = viewer
      ? '<div class="holdem-asset-ranking-mine">' +
        '<span>내 순위</span><strong>' + esc(viewer.rank + "위" +
        (totalPlayers ? " / " + totalPlayers + "명" : "")) + '</strong>' +
        '<small>총자산 ' + esc(formatHoldemAsset(viewer.totalAssets)) + '</small></div>'
      : "";
    var rowsHtml = rows.length
      ? rows.map(function (row) {
        var isMe = row.nickname === me.nick;
        return '<button class="holdem-asset-ranking-row' + (isMe ? ' is-me' : '') +
          '" type="button" data-lobby-holdem-rank-nick="' + esc(row.nickname) +
          '" role="listitem">' +
          holdemAssetRankingPositionHtml(row.rank) +
          '<span class="holdem-asset-ranking-player"><strong>' + esc(row.nickname) +
          (isMe ? '<i class="holdem-asset-ranking-me-tag">나</i>' : '') + '</strong>' +
          holdemAssetRankingTodayNetHtml(row.todayNet) + '</span>' +
          '<strong class="holdem-asset-ranking-assets">' +
          esc(formatHoldemAsset(row.totalAssets)) + '</strong></button>';
      }).join("")
      : '<p class="holdem-asset-ranking-status">아직 홀덤 자산 기록이 없습니다.</p>';
    $("rank-list").innerHTML = '<section class="rank-lobby-holdem">' + mineHtml +
      '<div class="holdem-asset-ranking-columns" aria-hidden="true">' +
      '<span>순위</span><span>플레이어</span><span>총자산</span></div>' +
      '<div class="holdem-asset-ranking-list" role="list">' + rowsHtml + '</div>' +
      '<p class="holdem-asset-ranking-note">' + minHands +
      '핸드 이상 진행한 플레이어의 총자산 순위입니다.</p></section>';
    bindLobbyHoldemRankingRows();
  }
  function loadLobbyHoldemRanking() {
    if (lobbyHoldemRankingCache) {
      renderLobbyHoldemRanking(lobbyHoldemRankingCache);
      return;
    }
    renderLobbyHoldemRankingStatus("홀덤 자산 랭킹을 불러오는 중입니다.");
    if (lobbyHoldemRankingPending) return;
    if (!window.Db || typeof Db.getHoldemAssetRanking !== "function" ||
        !me.nick || !sessionAuthHash) {
      renderLobbyHoldemRankingStatus("홀덤 자산 랭킹을 불러올 수 없습니다.");
      return;
    }
    lobbyHoldemRankingPending = true;
    var requestSeq = ++lobbyHoldemRankingRequestSeq;
    Promise.resolve(Db.getHoldemAssetRanking({
      nick: me.nick,
      hash: sessionAuthHash
    })).then(function (result) {
      if (requestSeq !== lobbyHoldemRankingRequestSeq) return;
      lobbyHoldemRankingPending = false;
      if (!result || !result.ok || !result.ranking) {
        if (lobbyHoldemRankingVisible()) {
          renderLobbyHoldemRankingStatus("홀덤 자산 랭킹을 불러오지 못했습니다.");
        }
        return;
      }
      lobbyHoldemRankingCache = result.ranking;
      if (lobbyHoldemRankingVisible()) renderLobbyHoldemRanking(result.ranking);
    }, function () {
      if (requestSeq !== lobbyHoldemRankingRequestSeq) return;
      lobbyHoldemRankingPending = false;
      if (lobbyHoldemRankingVisible()) {
        renderLobbyHoldemRankingStatus("홀덤 자산 랭킹을 불러오지 못했습니다.");
      }
    });
  }
  function renderRankTabs() {
    var tabs = $("rank-tabs"); if (!tabs) return;
    tabs.innerHTML = lobbyRankGames().map(function (id) {
      var label = id === "holdem" ? "홀덤" : gameName(id);
      return '<button class="rtab" data-g="' + esc(id) + '">' + esc(label) + '</button>';
    }).join("");
    var tbtns = tabs.querySelectorAll(".rtab");
    for (var i = 0; i < tbtns.length; i++) {
      tbtns[i].addEventListener("click", function () { rankTab = this.getAttribute("data-g"); renderSeason(); });
    }
  }
  function renderSeason() {
    var s = rankSeasons[rankSeasonIdx]; if (!s) return;
    var isCur = (s.key === currentSeason().key);
    $("rank-title").textContent = rankTitle();
    $("rank-detail").classList.add("hidden");
    $("rank-list").classList.remove("hidden");
    var tabs = $("rank-tabs");
    if (rankGame === "all") {
      if (tabs) {
        renderRankTabs();
        tabs.classList.remove("hidden");
        var tbtns = tabs.querySelectorAll(".rtab");
        for (var i = 0; i < tbtns.length; i++) tbtns[i].classList.toggle("active", tbtns[i].getAttribute("data-g") === rankTab);
      }
      if (rankTab === "holdem") {
        if ($("rank-season")) $("rank-season").style.display = "none";
        if ($("rank-info-btn")) $("rank-info-btn").classList.add("hidden");
        loadLobbyHoldemRanking();
        return;
      }
    } else if (tabs) {
      tabs.classList.add("hidden");
    }
    if ($("rank-info-btn")) $("rank-info-btn").classList.remove("hidden");
    if ($("rank-season")) $("rank-season").style.display = "";
    renderSeasonBar(s, isCur);
    if (rankGame === "all") {
      var r = computeSeasonRank((window.__gamesAll || {})[rankTab], s);
      renderRank(r.ranked, r.provisional);
    } else {
      var r2 = computeSeasonRank(window.__games, s);
      renderRank(r2.ranked, r2.provisional);
    }
  }
  function renderSeasonBar(s, isCur) {
    var bar = $("rank-season"); if (!bar) return;
    var canPrev = rankSeasonIdx > 0, canNext = rankSeasonIdx < rankSeasons.length - 1;
    bar.innerHTML = '<button class="season-nav" id="season-prev"' + (canPrev ? '' : ' disabled') + '>◀</button>'
      + '<div class="season-label"><span class="season-num">시즌 ' + s.snum + '</span>'
      + '<span class="season-sub ' + (isCur ? 'cur' : '') + '">' + s.label + ' · ' + (isCur ? '이번 시즌' : '지난 시즌') + '</span></div>'
      + '<button class="season-nav" id="season-next"' + (canNext ? '' : ' disabled') + '>▶</button>';
    if (canPrev) $("season-prev").addEventListener("click", function () { rankSeasonIdx--; renderSeason(); });
    if (canNext) $("season-next").addEventListener("click", function () { rankSeasonIdx++; renderSeason(); });
  }
  var ELO_START = 1000, ELO_K = 32, RANK_MIN_GAMES = 5;
  function ratingDeltaMap(games, season) {
    var chron = (games || []).filter(function (g) { return !season || gameInSeason(g, season); })
      .slice().sort(function (a, b) { return new Date(a.created_at) - new Date(b.created_at); });
    var map = {}, deltas = {};
    function ent(n) { if (!map[n]) map[n] = { elo: ELO_START }; return map[n]; }
    chron.forEach(function (g) {
      if (!g.black || !g.white || g.black === g.white) return;
      var b = ent(g.black), w = ent(g.white);
      var eb = 1 / (1 + Math.pow(10, (w.elo - b.elo) / 400));
      var sb = g.winner === "draw" ? 0.5 : (g.winner === "black" ? 1 : 0);
      var delta = Math.round(ELO_K * (sb - eb));
      if (g.id != null) deltas[g.id] = { black: delta, white: -delta };
      b.elo += delta; w.elo -= delta;
    });
    return deltas;
  }
  function aggregate(games) {
    var chron = games.slice().sort(function (a, b) { return new Date(a.created_at) - new Date(b.created_at); });
    var map = {};
    function ent(n) { if (!map[n]) map[n] = { nick: n, w: 0, l: 0, d: 0, elo: ELO_START }; return map[n]; }
    chron.forEach(function (g) {
      if (!g.black || !g.white || g.black === g.white) return;
      var b = ent(g.black), w = ent(g.white);
      var eb = 1 / (1 + Math.pow(10, (w.elo - b.elo) / 400));
      var sb = g.winner === "draw" ? 0.5 : (g.winner === "black" ? 1 : 0);
      var delta = Math.round(ELO_K * (sb - eb));
      if (g.winner === "draw") { b.d++; w.d++; }
      else if (g.winner === "black") { b.w++; w.l++; }
      else if (g.winner === "white") { w.w++; b.l++; }
      b.elo += delta; w.elo -= delta;
    });
    return Object.keys(map).map(function (k) {
      var s = map[k]; s.games = s.w + s.l + s.d;
      s.rate = s.games ? Math.round(s.w / s.games * 100) : 0;
      s.score = s.elo;
      return s;
    });
  }
  function rankRowHtml(s, mark, prov) {
    var meMark = (s.nick === me.nick) ? '<span class="rk-me">나</span>' : '';
    var rec = s.w + '승 ' + s.l + '패' + (s.d ? ' ' + s.d + '무' : '') + ' · 승률 ' + s.rate + '%';
    return '<div class="rrow' + (prov ? ' prov' : '') + '" data-nick="' + esc(s.nick) + '">'
      + '<span class="rk-rank">' + mark + '</span>'
      + '<span class="rk-name"><span class="rk-nick">' + esc(s.nick) + meMark + '</span><span class="rk-rec">' + rec + '</span></span>'
      + '<span class="rk-score' + (prov ? ' prov' : '') + '">' + s.score + '</span>'
      + '</div>';
  }
  function rankListHtml(ranked, provisional) {
    if (!ranked.length && !provisional.length) return '<p class="players-hint">아직 기록된 대국이 없어요. 한 판 두면 여기 올라옵니다!</p>';
    var medals = ["gold", "silver", "bronze"];
    var unit = "판";
    var html = "";
    if (ranked.length) {
      ranked.forEach(function (s, i) {
        var mark = i < 3 ? '<span class="rk-medal ' + medals[i] + '">' + (i + 1) + '</span>' : '<span class="rk-num">' + (i + 1) + '</span>';
        html += rankRowHtml(s, mark, false);
      });
    } else {
      html += '<p class="players-hint">아직 ' + RANK_MIN_GAMES + unit + ' 이상 둔 사람이 없어요. ' + RANK_MIN_GAMES + unit + ' 채우면 순위에 올라옵니다!</p>';
    }
    if (provisional.length) {
      html += '<div class="prov-divider"><span class="prov-title">배치 중</span><span class="prov-note">' + RANK_MIN_GAMES + unit + ' 채우면 순위 등록</span></div>';
      provisional.forEach(function (s) {
        html += rankRowHtml(s, '<span class="rk-prov">' + s.games + '/' + RANK_MIN_GAMES + '</span>', true);
      });
    }
    return html;
  }
  function bindRankRows() {
    var rows = $("rank-list").querySelectorAll(".rrow");
    for (var i = 0; i < rows.length; i++) rows[i].addEventListener("click", function () { showPlayerDetail(this.getAttribute("data-nick")); });
  }
  function renderRank(ranked, provisional) {
    $("rank-list").innerHTML = rankListHtml(ranked, provisional);
    bindRankRows();
  }
  function fmtDate(iso) {
    if (!iso) return "";
    var d = new Date(iso);
    var hh = ("0" + d.getHours()).slice(-2);
    var mm = ("0" + d.getMinutes()).slice(-2);
    return '<span>' + (d.getMonth() + 1) + "/" + d.getDate() + '</span><span>' + hh + ":" + mm + '</span>';
  }
  var detailToken = 0;
  async function movesetFor(games) {
    var set = {};
    if (!window.Db || !Db.gamesWithMoves) return set;
    var ids = games.filter(function (g) { return (g.game === "omok" || !g.game) && g.id != null; }).slice(0, 40).map(function (g) { return g.id; });
    if (!ids.length) return set;
    var have = await Db.gamesWithMoves(ids);
    have.forEach(function (id) { set[id] = 1; });
    return set;
  }
  async function showPlayerDetail(nick) {
    var tok = ++detailToken;
    var s = rankSeasons[rankSeasonIdx];
    var src = (rankGame === "all") ? ((window.__gamesAll || {})[rankTab] || []) : (window.__games || []);
    var games = src.filter(function (g) { return (g.black === nick || g.white === nick) && (!s || gameInSeason(g, s)); });
    $("rank-list").classList.add("hidden");
    if ($("rank-tabs")) $("rank-tabs").classList.add("hidden");
    if ($("rank-season")) $("rank-season").style.display = "none";
    var box = $("rank-detail");
    box.classList.remove("hidden");
    $("rank-title").textContent = nick + " 전적" + (s ? " · " + s.label : "");
    var deltaMap = ratingDeltaMap(src, s);
    var moveSet = await movesetFor(games);
    if (tok !== detailToken) return;
    var html = '<button class="btn-flat rank-back">← 목록</button>' + (me.isAdmin ? '<button class="rank-edit-btn">편집</button>' : '');
    if (!games.length) html += '<p class="players-hint">기록이 없어요.</p>';
    else {
      html += '<div class="detail-list">';
      var replayList = []; window.__replayGames = replayList;
      games.forEach(function (g) {
        var opp = g.black === nick ? g.white : g.black;
        var myColor = g.black === nick ? "black" : "white";
        var result = g.winner === "draw" ? "무" : (g.winner === myColor ? "승" : "패");
        var rcls = result === "승" ? "res-win" : result === "패" ? "res-lose" : "res-draw";
        var colorTag = myColor === "black" ? "흑" : "백";
        var rbtn = "";
        if (moveSet[g.id] && replayList.length < 20) {
          var ri = replayList.length; replayList.push(g);
          rbtn = '<button class="replay-btn" data-replay="' + ri + '">복기</button>';
        }
        var pointDelta = deltaMap[g.id] ? deltaMap[g.id][myColor] : null;
        var pointCls = pointDelta > 0 ? "up" : pointDelta < 0 ? "down" : "same";
        var pointHtml = pointDelta == null ? "" : '<span class="d-points ' + pointCls + '">' + (pointDelta > 0 ? "+" : "") + pointDelta + '점</span>';
        var delbtn = me.isAdmin ? '<button class="del-game-btn" data-del="' + g.id + '">✕</button>' : "";
        html += '<div class="drow"><span class="' + rcls + '">' + result + '</span><span class="d-color">' + colorTag + '</span><span class="d-vs">vs</span><span class="d-opp" data-opp="' + esc(opp) + '">' + esc(opp) + '</span>' + pointHtml + '<span class="d-date">' + fmtDate(g.created_at) + '</span>' + rbtn + delbtn + '</div>';
      });
      html += '</div>';
    }
    box.innerHTML = html;
    box.querySelector(".rank-back").addEventListener("click", function () {
      box.classList.add("hidden");
      renderSeason();
    });
    bindReplayBtns(box);
    bindDelBtns(box);
    bindEditBtn(box);
    var opps = box.querySelectorAll(".d-opp");
    for (var j = 0; j < opps.length; j++) opps[j].addEventListener("click", (function (n) { return function () { showHeadToHead(n, this.getAttribute("data-opp")); }; })(nick));
  }
  function bindReplayBtns(box) {
    var rbtns = box.querySelectorAll(".replay-btn");
    for (var i = 0; i < rbtns.length; i++) rbtns[i].addEventListener("click", function () {
      openReplay(window.__replayGames[+this.getAttribute("data-replay")]);
    });
  }
  var delArmedId = null, delArmTimer = null;
  function bindDelBtns(box) {
    if (!me.isAdmin) return;
    var btns = box.querySelectorAll(".del-game-btn");
    for (var i = 0; i < btns.length; i++) btns[i].addEventListener("click", function () { delGameArmed(this); });
  }
  function bindEditBtn(box) {
    if (!me.isAdmin) return;
    var eb = box.querySelector(".rank-edit-btn"); if (!eb) return;
    eb.addEventListener("click", function () {
      var on = box.classList.toggle("editing");
      eb.textContent = on ? "완료" : "편집";
      eb.classList.toggle("editing", on);
    });
  }
  function delGameArmed(btn) {
    if (!me.isAdmin) return;
    var id = btn.getAttribute("data-del");
    if (delArmedId !== id) {
      delArmedId = id; btn.classList.add("armed"); toast("한 번 더 누르면 삭제돼요");
      clearTimeout(delArmTimer); delArmTimer = setTimeout(function () { delArmedId = null; btn.classList.remove("armed"); }, 3000);
      return;
    }
    delArmedId = null; clearTimeout(delArmTimer);
    if (!(window.Db && Db.deleteGame)) return;
    btn.textContent = "…"; btn.disabled = true;
    Db.deleteGame(id).then(function (r) {
      if (r && r.error) { toast("삭제 실패: " + (r.error.message || "권한")); btn.textContent = "✕"; btn.disabled = false; btn.classList.remove("armed"); return; }
      toast("대국 기록을 삭제했어요");
      if (window.Net && Net.sendLobby) Net.sendLobby({ t: "scores", game: rankGame });
      refreshScores();
      openRank(rankGame);
    }).catch(function () { toast("삭제 오류"); btn.textContent = "✕"; btn.disabled = false; btn.classList.remove("armed"); });
  }
  async function showHeadToHead(nick, opp) {
    var tok = ++detailToken;
    var s = rankSeasons[rankSeasonIdx];
    var src = (rankGame === "all") ? ((window.__gamesAll || {})[rankTab] || []) : (window.__games || []);
    var games = src.filter(function (g) {
      return (((g.black === nick && g.white === opp) || (g.black === opp && g.white === nick))) && (!s || gameInSeason(g, s));
    });
    var win = 0, lose = 0, draw = 0;
    games.forEach(function (g) {
      var myColor = g.black === nick ? "black" : "white";
      if (g.winner === "draw") draw++; else if (g.winner === myColor) win++; else lose++;
    });
    var box = $("rank-detail");
    $("rank-title").textContent = "맞대결";
    var moveSet = await movesetFor(games);
    if (tok !== detailToken) return;
    var html = '<button class="btn-flat rank-back">← ' + esc(nick) + ' 전적</button>' + (me.isAdmin ? '<button class="rank-edit-btn">편집</button>' : '');
    html += '<div class="h2h-score"><span class="h2h-side">' + esc(nick) + '</span>'
      + '<span class="h2h-nums"><b class="h2h-w">' + win + '</b><span class="h2h-sep">:</span><b class="h2h-l">' + lose + '</b></span>'
      + '<span class="h2h-side">' + esc(opp) + '</span></div>';
    html += '<div class="h2h-sub">' + esc(nick) + ' 기준 · ' + win + '승 ' + lose + '패' + (draw ? ' ' + draw + '무' : '') + '</div>';
    if (!games.length) html += '<p class="players-hint">맞대결 기록이 없어요.</p>';
    else {
      html += '<div class="detail-list">';
      var replayList = []; window.__replayGames = replayList;
      games.forEach(function (g) {
        var myColor = g.black === nick ? "black" : "white";
        var result = g.winner === "draw" ? "무" : (g.winner === myColor ? "승" : "패");
        var rcls = result === "승" ? "res-win" : result === "패" ? "res-lose" : "res-draw";
        var colorTag = myColor === "black" ? "흑" : "백";
        var rbtn = "";
        if (moveSet[g.id] && replayList.length < 20) {
          var ri = replayList.length; replayList.push(g);
          rbtn = '<button class="replay-btn" data-replay="' + ri + '">복기</button>';
        }
        var delbtn = me.isAdmin ? '<button class="del-game-btn" data-del="' + g.id + '">✕</button>' : "";
        html += '<div class="drow"><span class="' + rcls + '">' + result + '</span><span class="d-color">' + colorTag + '으로</span><span class="d-date">' + fmtDate(g.created_at) + '</span>' + rbtn + delbtn + '</div>';
      });
      html += '</div>';
    }
    box.innerHTML = html;
    box.querySelector(".rank-back").addEventListener("click", function () { showPlayerDetail(nick); });
    bindReplayBtns(box);
    bindDelBtns(box);
    bindEditBtn(box);
  }
  var replayMoves = [], replayIdx = 0, replayCtx = null;
  async function openReplay(g) {
    if (!g) return;
    var moves = g.moves;
    if (!moves && window.Db && Db.getGameMoves) moves = await Db.getGameMoves(g.id);
    if (!moves || !moves.length) { toast("이 경기는 기보가 없어요"); return; }
    replayMoves = moves;
    replayIdx = replayMoves.length;
    var cv = $("replay-canvas"); if (cv) replayCtx = cv.getContext("2d");
    var wtxt = g.winner === "draw" ? "무승부" : ((g.winner === "black" ? g.black : g.white) + "님 승리");
    $("replay-title").textContent = "흑 " + g.black + " vs 백 " + g.white + " · " + wtxt;
    openModal("replay-modal");
    renderReplay();
  }
  function renderReplay() {
    var ctx = replayCtx; if (!ctx) return;
    var W = 360, N = SIZE, M = 18, GP = (W - 2 * M) / (N - 1);
    function P(i) { return M + i * GP; }
    ctx.clearRect(0, 0, W, W);
    ctx.fillStyle = "#D8AA63"; ctx.fillRect(0, 0, W, W);
    ctx.strokeStyle = "#9A7B45"; ctx.lineWidth = 1.2; ctx.beginPath();
    for (var i = 0; i < N; i++) { ctx.moveTo(P(0), P(i)); ctx.lineTo(P(N - 1), P(i)); ctx.moveTo(P(i), P(0)); ctx.lineTo(P(i), P(N - 1)); }
    ctx.stroke();
    var last = null;
    for (var k = 0; k < replayIdx; k++) {
      var mv = replayMoves[k]; if (!mv) continue;
      var x = P(mv.c), y = P(mv.r), rad = GP * 0.44;
      ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2);
      ctx.fillStyle = (mv.color === BLACK) ? "#1b1b1b" : "#f6f6f6"; ctx.fill();
      strokeBoundaryCircle(ctx, x, y, rad, "rgba(0,0,0,.45)", 0.8);
      if (k === replayIdx - 1) last = { x: x, y: y, rad: rad };
    }
    if (last) strokeBoundaryCircle(ctx, last.x, last.y, last.rad, "#D94A2F", 2);
    if ($("replay-move")) $("replay-move").textContent = replayIdx + " / " + replayMoves.length + "수";
  }

  // ---------- 보드 ----------
  function layoutBoard() {
    canvas = $("board");
    syncBoardResolution();
    if (!boardResizeBound) {
      boardResizeBound = true;
      window.addEventListener("resize", function () {
        clearTimeout(boardResizeId);
        boardResizeId = setTimeout(function () {
          if (!canvas) return;
          syncBoardResolution();
          render();
        }, 80);
      });
    }
    loadStoneImages();
  }
  function syncBoardResolution() {
    if (!canvas) return;
    var ratio = Math.max(1, Math.min(3, Number(window.devicePixelRatio) || 1));
    var backingSize = Math.round(BOARD_SIZE * ratio);
    if (canvas.width !== backingSize || canvas.height !== backingSize || boardPixelRatio !== ratio) {
      canvas.width = backingSize;
      canvas.height = backingSize;
      boardPixelRatio = ratio;
    }
    ctx = canvas.getContext("2d");
    var renderScale = backingSize / BOARD_SIZE;
    ctx.setTransform(renderScale, 0, 0, renderScale, 0, 0);
    ctx.imageSmoothingEnabled = true;
    if ("imageSmoothingQuality" in ctx) ctx.imageSmoothingQuality = "high";
    GAP = (BOARD_SIZE - 2 * MARGIN) / (SIZE - 1);
    RADIUS = GAP * 0.5;
  }
  function px(i) { return MARGIN + i * GAP; }
  function strokeBoundaryCircle(target, x, y, radius, color, width, dash) {
    target.save();
    target.shadowColor = "transparent";
    target.strokeStyle = color;
    target.lineWidth = width;
    if (target.setLineDash) target.setLineDash(dash || []);
    target.beginPath();
    target.arc(x, y, radius, 0, Math.PI * 2);
    target.stroke();
    target.restore();
  }
  function localAssetUrl(path) {
    return window.AppShell && AppShell.assetUrl ? AppShell.assetUrl(path) : path;
  }
  function loadStoneImages() {
    if (stoneImages.black && stoneImages.white) return;
    function load(kind, path) {
      var img = new Image();
      img.onload = function () {
        stoneImages.ready = !!(stoneImages.black && stoneImages.black.complete && stoneImages.black.naturalWidth &&
          stoneImages.white && stoneImages.white.complete && stoneImages.white.naturalWidth);
        render();
      };
      img.onerror = function () { stoneImages[kind] = null; };
      img.src = localAssetUrl(path);
      stoneImages[kind] = img;
    }
    load("black", "assets/stone-black.png");
    load("white", "assets/stone-white.png");
  }
  function drawProHintVariation() {
    for (var i = 0; i < proHintVariation.length; i++) {
      var step = proHintVariation[i];
      var x = px(step.c), y = px(step.r);
      ctx.save();
      ctx.globalAlpha = i === 0 ? 0.9 : 0.76;
      drawStone(x, y, step.color);
      ctx.restore();
      if (i === 0) strokeBoundaryCircle(ctx, x, y, RADIUS, "#F3612A", 1.8);
      ctx.save();
      ctx.shadowColor = "transparent";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = "900 " + Math.max(12, RADIUS * 0.92) + "px sans-serif";
      ctx.lineWidth = Math.max(2, RADIUS * 0.16);
      ctx.strokeStyle = step.color === BLACK ? "rgba(0,0,0,.72)" : "rgba(255,255,255,.76)";
      ctx.fillStyle = step.color === BLACK ? "#FFFFFF" : "#173747";
      ctx.strokeText(String(step.number), x, y + 0.5);
      ctx.fillText(String(step.number), x, y + 0.5);
      ctx.restore();
    }
  }
  function drawMoveCount(count) {
    var label = Math.max(0, Math.floor(Number(count) || 0)) + "수";
    ctx.save();
    ctx.font = "800 13px sans-serif";
    ctx.textAlign = "right";
    ctx.textBaseline = "bottom";
    ctx.lineJoin = "round";
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = "rgba(216,170,99,.94)";
    ctx.fillStyle = "rgba(14,42,58,.88)";
    ctx.strokeText(label, BOARD_SIZE - 7, BOARD_SIZE - 6);
    ctx.fillText(label, BOARD_SIZE - 7, BOARD_SIZE - 6);
    ctx.restore();
  }
  function render() {
    if (!ctx) return;
    var W = BOARD_SIZE;
    var position = instantReplayPosition(), board = position.board;
    ctx.clearRect(0, 0, W, W);
    ctx.fillStyle = "#D8AA63"; ctx.fillRect(0, 0, W, W);
    ctx.strokeStyle = "#9A7B45"; ctx.lineWidth = 1.4; ctx.beginPath();
    for (var i = 0; i < SIZE; i++) {
      ctx.moveTo(px(0), px(i)); ctx.lineTo(px(SIZE - 1), px(i));
      ctx.moveTo(px(i), px(0)); ctx.lineTo(px(i), px(SIZE - 1));
    }
    ctx.stroke();
    var stars = [3, 7, 11]; ctx.fillStyle = "#6E5327";
    for (var a = 0; a < 3; a++) for (var b = 0; b < 3; b++) { ctx.beginPath(); ctx.arc(px(stars[a]), px(stars[b]), 3.2, 0, Math.PI * 2); ctx.fill(); }
    if (!instantReplay && !G.over && G.turn === BLACK) {
      var pts = Renju.forbiddenPoints(board);
      ctx.strokeStyle = "#D23B3B"; ctx.lineWidth = 2.4;
      for (var p = 0; p < pts.length; p++) {
        var x = px(pts[p].c), y = px(pts[p].r), d = RADIUS * 0.55;
        ctx.beginPath(); ctx.moveTo(x - d, y - d); ctx.lineTo(x + d, y + d); ctx.moveTo(x + d, y - d); ctx.lineTo(x - d, y + d); ctx.stroke();
      }
    }
    // Shadows are painted first so every neighboring stone remains above them.
    for (var sr = 0; sr < SIZE; sr++) for (var sc = 0; sc < SIZE; sc++) if (board[sr][sc]) drawStoneShadow(px(sc), px(sr), board[sr][sc]);
    for (var r = 0; r < SIZE; r++) for (var c = 0; c < SIZE; c++) if (board[r][c]) drawStone(px(c), px(r), board[r][c]);
    if (!instantReplay && hasCurrentProHintVariation()) {
      drawProHintVariation();
    } else if (!instantReplay && hasCurrentProHint()) {
      var hintX = px(proHint.c), hintY = px(proHint.r);
      ctx.save();
      ctx.fillStyle = "rgba(47,184,158,.22)";
      ctx.beginPath(); ctx.arc(hintX, hintY, RADIUS, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      strokeBoundaryCircle(ctx, hintX, hintY, RADIUS, "#0B6B61", 2.6, [6, 4]);
      ctx.save();
      ctx.fillStyle = "#F3612A";
      ctx.beginPath(); ctx.arc(hintX, hintY, 4, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    if (!instantReplay && preview) {
      var badPrev = G.over || board[preview.r][preview.c] !== 0 || (netMode && G.seats[colorName(G.turn)] !== me.nick);
      if (badPrev) { preview = null; if ($("confirm-bar")) $("confirm-bar").classList.add("hidden"); }
      else {
        ctx.globalAlpha = 0.42;
        drawStone(px(preview.c), px(preview.r), G.turn);
        ctx.globalAlpha = 1;
        strokeBoundaryCircle(ctx, px(preview.c), px(preview.r), RADIUS, "#2FB89E", 2.2);
      }
    }
    if (position.lastMove) drawLastMoveMarker(position.lastMove, board);
    if (!instantReplay && shouldRevealOmokWin()) drawWinningLineHighlight(G.winningLine, G.lastMove, board);
    drawMoveCount(position.moveCount);
    var cnt = stoneCount();
    if (cnt === lastStoneCount + 1 && isOmokFamily(curGame)) playStone();
    lastStoneCount = cnt;
  }
  function setStoneShadow(color) {
    ctx.shadowColor = color === WHITE ? "rgba(42,29,16,.31)" : "rgba(42,29,16,.28)";
    ctx.shadowBlur = RADIUS * 0.28 * boardPixelRatio;
    ctx.shadowOffsetX = RADIUS * 0.1 * boardPixelRatio;
    ctx.shadowOffsetY = RADIUS * 0.18 * boardPixelRatio;
  }
  function drawStoneShadow(x, y, color) {
    ctx.save();
    setStoneShadow(color);
    ctx.fillStyle = "#D8AA63";
    ctx.beginPath();
    ctx.arc(x, y, RADIUS * 0.97, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  function drawLastMoveMarker(move, board) {
    board = board || G.board;
    var color = board[move.r] && board[move.r][move.c];
    if (color !== BLACK && color !== WHITE) return;
    strokeBoundaryCircle(ctx, px(move.c), px(move.r), RADIUS, "#D94A2F", 2);
  }
  function drawWinningLineHighlight(line, lastMove, board) {
    if (!line || line.length < 5) return;
    var pulse = 0.45 + 0.55 * ((Math.sin(Date.now() / 115) + 1) / 2);
    var softAlpha = 0.14 + pulse * 0.18;
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.shadowColor = "rgba(255,207,94,.8)";
    ctx.shadowBlur = RADIUS * (0.42 + pulse * 0.45);
    if (line.length > 1) {
      ctx.beginPath();
      ctx.moveTo(px(line[0].c), px(line[0].r));
      for (var i = 1; i < line.length; i++) ctx.lineTo(px(line[i].c), px(line[i].r));
      ctx.strokeStyle = "rgba(255,230,118," + softAlpha + ")";
      ctx.lineWidth = RADIUS * 1.58;
      ctx.stroke();
      ctx.strokeStyle = "rgba(243,97,42," + (0.44 + pulse * 0.34) + ")";
      ctx.lineWidth = Math.max(3, RADIUS * 0.22);
      ctx.stroke();
    }
    for (var j = 0; j < line.length; j++) {
      var p = line[j];
      if (!p || !board[p.r] || (board[p.r][p.c] !== BLACK && board[p.r][p.c] !== WHITE)) continue;
      ctx.fillStyle = "rgba(255,236,158," + softAlpha + ")";
      ctx.beginPath(); ctx.arc(px(p.c), px(p.r), RADIUS * 1.08, 0, Math.PI * 2); ctx.fill();
    }
    if (lastMove) {
      var x = px(lastMove.c), y = px(lastMove.r);
      strokeBoundaryCircle(ctx, x, y, RADIUS * 1.25, "rgba(243,97,42," + (0.72 + pulse * 0.24) + ")", Math.max(2.6, RADIUS * 0.16));
    }
    ctx.restore();
  }
  function drawStone(x, y, color) {
    var img = color === BLACK ? stoneImages.black : stoneImages.white;
    if (img && img.complete && img.naturalWidth) {
      var sourceX = img.naturalWidth * STONE_SOURCE_INSET;
      var sourceY = img.naturalHeight * STONE_SOURCE_INSET;
      var sourceWidth = img.naturalWidth - sourceX * 2;
      var sourceHeight = img.naturalHeight - sourceY * 2;
      var size = RADIUS * 2;
      ctx.save();
      ctx.drawImage(img, sourceX, sourceY, sourceWidth, sourceHeight, x - size / 2, y - size / 2, size, size);
      ctx.restore();
      return;
    }
    ctx.save();
    ctx.beginPath(); ctx.arc(x, y, RADIUS, 0, Math.PI * 2);
    if (color === BLACK) { ctx.fillStyle = "#1A1A1A"; ctx.fill(); }
    else { ctx.fillStyle = "#F7F7F2"; ctx.fill(); }
    ctx.restore();
    strokeBoundaryCircle(ctx, x, y, RADIUS, color === BLACK ? "#000" : "#B9B4A6", 0.8);
  }
  function onBoardTap(ev) {
    if (G.over) return;
    if (!G.started) { toast("‘대국 신청’ 버튼을 눌러 시작해요"); return; }
    var rect = canvas.getBoundingClientRect();
    var scale = BOARD_SIZE / rect.width;
    var pt = ev.touches ? ev.touches[0] : ev;
    var x = (pt.clientX - rect.left) * scale, y = (pt.clientY - rect.top) * scale;
    var c = Math.round((x - MARGIN) / GAP), r = Math.round((y - MARGIN) / GAP);
    if (r < 0 || r >= SIZE || c < 0 || c >= SIZE) return;
    if (netMode && !myMoveAllowed()) {
      var mine = (G.seats.black === me.nick || G.seats.white === me.nick);
      toast(mine ? "지금은 상대 차례예요" : "관전 중이에요");
      return;
    }
    if (G.board[r][c] !== 0) { toast("이미 돌이 있어요"); return; }
    var chk = Renju.checkMove(G.board, r, c, G.turn);
    if (!chk.legal) { toast(reasonText(chk.reason)); return; }
    if (proHintPending) clearProHint(true);
    else if (proHintLineVisible) hideProHintExplanation();
    preview = { r: r, c: c };
    $("confirm-bar").classList.remove("hidden");
    render();
  }
  function confirmPlace() {
    if (!preview) return;
    var p = preview; preview = null;
    $("confirm-bar").classList.add("hidden");
    clearProHint(true);
    submitMove(p.r, p.c);
  }

  // ---------- 채팅 ----------
  var NICK_COLORS = (function () {
    var arr = [];
    for (var i = 0; i < 50; i++) {
      var h = Math.round((i * 137.508) % 360);
      arr.push("hsl(" + h + ",70%,68%)");
    }
    return arr;
  })();
  function nickColor(nick) {
    nick = String(nick || "");
    var custom = sanitizeNickColor(nickColorOverrides[nick]);
    if (custom) return custom;
    var h = 0;
    for (var i = 0; i < nick.length; i++) h = (h * 31 + nick.charCodeAt(i)) >>> 0;
    return NICK_COLORS[h % 50];
  }
  function makeChatLine(who, text) {
    var div = document.createElement("div");
    div.className = "chat-line " + (who === "__sys" ? "sys" : "");
    if (who === "__sys") div.textContent = text;
    else div.innerHTML = '<span class="chat-nick" style="color:' + nickColor(who) + '">' + esc(who) + '</span> ' + esc(text);
    return div;
  }
  function chatRoomOf(game) { return curRoomId ? ("r:" + curRoomId) : roomName(); }
  var unreadCount = {};
  (window.GameCatalog ? GameCatalog.families() : ["omok", "alk"]).forEach(function (family) { unreadCount[family] = 0; });
  function holdemChatInputFocused() {
    var input = $("holdem-chat-input");
    return !!(input && document.activeElement === input && activeFamily() === "holdem");
  }
  function createOverlayLine(family, nick, text, overlaySide) {
    var line = document.createElement("div");
    var isSystem = nick === "__sys";
    var isRight = family === "catchmind" && overlaySide === "right";
    line.className = "ov-line" + (isSystem ? " system" : "") + (isRight ? " right" : "");
    line.innerHTML = isSystem ? esc(text) : '<span class="ov-nick" style="color:' + nickColor(nick) + '">' + esc(nick) + '</span>' + esc(text);
    return line;
  }
  function renderHoldemChatHistory() {
    var screen = $("holdemgame");
    var historySurface = $("holdem-chat-history");
    var focused = holdemChatInputFocused();
    if (screen) screen.classList.toggle("is-chat-focused", focused);
    if (!historySurface || !focused) return;
    var hadHistory = historySurface.children && historySurface.children.length > 0;
    var distanceFromBottom = historySurface.scrollHeight - historySurface.scrollTop - historySurface.clientHeight;
    var shouldStickToBottom = !hadHistory || distanceFromBottom <= 12;
    var previousScrollTop = historySurface.scrollTop;
    var recent = [];
    for (var i = 0; i < sessionChat.length; i++) {
      var row = sessionChat[i];
      if (!row || row.game !== "holdem" || !row.text) continue;
      recent.push(row);
    }
    historySurface.innerHTML = "";
    for (var j = 0; j < recent.length; j++) {
      var line = createOverlayLine("holdem", recent[j].who, recent[j].text);
      line.classList.add("show");
      historySurface.appendChild(line);
    }
    historySurface.scrollTop = shouldStickToBottom ? historySurface.scrollHeight : previousScrollTop;
  }
  function renderUnread(game) {
    if (unreadCount[game] == null) unreadCount[game] = 0;
    var n = unreadCount[game];
    var tabs = document.querySelectorAll(".game-tab." + (game === "omok" ? "omok-tab" : "alk-tab"));
    for (var i = 0; i < tabs.length; i++) {
      tabs[i].classList.toggle("has-unread", n > 0);
      var badge = tabs[i].querySelector(".gt-unread");
      if (badge) badge.textContent = n > 0 ? (n > 99 ? "99+" : String(n)) : "";
    }
  }
  function bumpUnread(game) { if (unreadCount[game] == null) unreadCount[game] = 0; unreadCount[game]++; renderUnread(game); }
  function clearUnread(game) { unreadCount[game] = 0; renderUnread(game); }
  function showWinChatOnce(game, seq, text) {
    if (!text) return;
    if (gameFamily(game) === "alk") {
      if (alkWinChatSeq === seq) return;
      alkWinChatSeq = seq;
    } else {
      if (omokWinChatSeq === seq) return;
      omokWinChatSeq = seq;
    }
    addChatTo(game, "__sys", text);
  }
  function announceOmokWinChat() {
    if (!G.winner || G.draw) return;
    var nick = seatDisplay(seatName(colorName(G.winner))) || (G.winner === BLACK ? "흑" : "백");
    G.winChatText = nick + "님 승리!";
  }
  function alkWinChatText(winner) {
    var nick = winner === "b" ? A.seats.black : A.seats.white;
    return (nick || (winner === "b" ? "흑" : "백")) + "님 승리!";
  }
  function addChatTo(game, who, text, live, overlaySide) {
    game = gameFamily(game);
    var log = $(gameUi(game).chatLogId);
    if (log) { log.appendChild(makeChatLine(who, text)); log.scrollTop = log.scrollHeight; }
    sessionChat.push({ game: game, who: who, text: text });
    if (live && who !== "__sys") {
      pushOverlay(game, who, text, overlaySide);
      if (game !== activeFamily()) bumpUnread(game);
    }
  }
  function addSysBoth(text) {
    (window.GameCatalog ? GameCatalog.families() : ["omok", "alk"]).forEach(function (family) {
      addChatTo(family, "__sys", text);
    });
    if (activeFamily() === "catchmind") pushOverlay("catchmind", "__sys", text);
  }
  function pushOverlay(game, nick, text, overlaySide) {
    var family = gameFamily(game);
    var ov = $(gameUi(family).chatOverlayId); if (!ov) return;
    if (family === "holdem" && holdemChatInputFocused()) {
      pushOverlayToast(family, nick, text, overlaySide, ov);
      renderHoldemChatHistory();
      return;
    }
    pushOverlayToast(family, nick, text, overlaySide, ov);
  }
  function pushOverlayToast(family, nick, text, overlaySide, ov) {
    ov = ov || $(gameUi(family).chatOverlayId); if (!ov) return;
    var line = createOverlayLine(family, nick, text, overlaySide);
    ov.appendChild(line);
    var maxLines = family === "catchmind" || family === "holdem" ? 5 : 3;
    while (ov.children.length > maxLines) ov.removeChild(ov.children[0]);
    refreshOverlayOpacity(family, ov);
    setTimeout(function () { line.classList.add("show"); refreshOverlayOpacity(family, ov); }, 20);
    setTimeout(function () {
      line.classList.remove("show");
      setTimeout(function () {
        if (line.parentNode) line.parentNode.removeChild(line);
        refreshOverlayOpacity(family, ov);
      }, 300);
    }, family === "holdem" ? 7000 : 4500);
  }
  function refreshOverlayOpacity(family, ov) {
    if (family !== "catchmind" || !ov) return;
    var lines = ov.children;
    for (var i = 0; i < lines.length; i++) {
      var distanceFromNewest = lines.length - 1 - i;
      lines[i].style.setProperty("--overlay-opacity", String(Math.max(.22, 1 - distanceFromNewest * .2)));
    }
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (m) { return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[m]; }); }
  function sendChatText(game, text, options) {
    game = gameFamily(game);
    var v = String(text || "").trim().slice(0, 80); if (!v) return false;
    var ctrl = gameController(game);
    if (ctrl && ctrl.canChat && !ctrl.canChat(me.nick)) return false;
    var showImmediately = !(options && options.suppressOverlay);
    if (netMode) {
      addChatTo(game, me.nick, v, showImmediately);
      Net.send({ t: "chat", game: game, nick: me.nick, text: v });
      if (window.Db) Db.addChatMsg(chatRoomOf(game), me.nick, v);
    } else addChatTo(game, me.nick, v, showImmediately);
    return true;
  }
  function sendChat(game) {
    game = gameFamily(game);
    var inp = $(gameUi(game).chatInputId);
    if (!inp) return;
    if (sendChatText(game, inp.value)) inp.value = "";
  }

  function setHoldemChatFocusState(focused) {
    var screen = $("holdemgame");
    if (screen) screen.classList.toggle("is-chat-focused", !!focused && activeFamily() === "holdem");
    if (focused) {
      renderHoldemChatHistory();
    }
    else if ($("holdem-chat-history")) {
      $("holdem-chat-history").innerHTML = "";
    }
  }

  // ---------- 토스트 ----------
  var toastId = null;
  function toast(msg, ms) {
    var t = $("toast");
    if (!t) { t = document.createElement("div"); t.id = "toast"; t.className = "toast"; document.body.appendChild(t); }
    t.textContent = msg; t.classList.add("show");
    clearTimeout(toastId); toastId = setTimeout(function () { t.classList.remove("show"); }, ms || 1800);
  }

  var proLoadHideId = null;
  function ensureProLoadProgress() {
    var box = $("pro-load-progress");
    if (box) return box;
    box = document.createElement("div");
    box.id = "pro-load-progress";
    box.className = "pro-load-progress hidden";
    box.setAttribute("role", "status");
    box.setAttribute("aria-live", "polite");
    box.innerHTML = '<div class="pro-load-top"><span id="pro-load-label">프로 AI 다운로드 중</span><strong id="pro-load-percent">0%</strong></div>' +
      '<div id="pro-load-track" class="pro-load-track" role="progressbar" aria-label="프로 AI 준비 진행률" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><span id="pro-load-bar"></span></div>';
    document.body.appendChild(box);
    return box;
  }
  function showProLoadProgress(percent, phase) {
    var box = ensureProLoadProgress();
    percent = Math.max(0, Math.min(100, Math.floor(Number(percent) || 0)));
    clearTimeout(proLoadHideId); proLoadHideId = null;
    $("pro-load-label").textContent = phase === "ready" ? "프로 AI 준비 완료" :
      (phase === "initializing" ? "프로 엔진 초기화 중" : "프로 AI 다운로드 중");
    $("pro-load-percent").textContent = percent + "%";
    $("pro-load-bar").style.width = percent + "%";
    $("pro-load-track").setAttribute("aria-valuenow", String(percent));
    box.classList.remove("hidden");
  }
  function hideProLoadProgress() {
    clearTimeout(proLoadHideId); proLoadHideId = null;
    var box = $("pro-load-progress");
    if (box) box.classList.add("hidden");
  }
  function finishProLoadProgress() {
    showProLoadProgress(100, "ready");
    proLoadHideId = setTimeout(hideProLoadProgress, 650);
  }

  // ---------- 사운드 ----------
  // Animal Pang owns its audio while open. The lobby's silent media loop
  // must not keep a second media session alive alongside it on iPhone.
  function pauseLobbyAudio() {
    var loopPlaying = silenceEl && !silenceEl.paused;
    var contextRunning = audioCtx && audioCtx.state === "running" && audioCtx.suspend;
    lobbyAudioOnHold = true;
    try {
      if (silenceEl) silenceEl.pause();
      if (contextRunning) audioCtx.suspend().catch(function () {});
    } catch (e) {}
    return function () {
      lobbyAudioOnHold = false;
      if (document.hidden || soundMuted) return;
      try {
        if (contextRunning) audioCtx.resume().catch(function () {});
      } catch (e) {}
      if (loopPlaying) unlockSilentSwitch();
    };
  }
  function initAudio() {
    if (lobbyAudioOnHold) return;
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === "suspended") audioCtx.resume();
      if (!stoneBuffer && !stoneLoading) loadStoneSound();
      if (!inoutBuffer && !inoutLoading) loadInOutSound();
      if (!winBuffer && !winLoading) loadWinSound();
      if (!warnBuffer && !warnLoading) loadWarnSound();
      if (!seatBuffer && !seatLoading) loadSeatSound();
      if (!leaveBuffer && !leaveLoading) loadLeaveSound();
      if (!hitBuffer && !hitLoading) loadHitSound();
      if (!alkRouletteBuffer && !alkRouletteLoading) loadAlkRouletteSound();
      unlockSilentSwitch();
    } catch (e) {}
  }
  function loadInOutSound() {
    if (!audioCtx) return;
    inoutLoading = true;
    fetch("assets/inout.mp3").then(function (r) { return r.arrayBuffer(); })
      .then(function (ab) { return audioCtx.decodeAudioData(ab); })
      .then(function (buf) { inoutBuffer = buf; })
      .catch(function () { inoutLoading = false; });
  }
  function loadWinSound() {
    if (!audioCtx) return;
    winLoading = true;
    fetch("assets/win.mp3").then(function (r) { return r.arrayBuffer(); })
      .then(function (ab) { return audioCtx.decodeAudioData(ab); })
      .then(function (buf) { winBuffer = buf; })
      .catch(function () { winLoading = false; });
  }
  function loadWarnSound() {
    if (!audioCtx) return;
    warnLoading = true;
    fetch("assets/warn.mp3").then(function (r) { return r.arrayBuffer(); })
      .then(function (ab) { return audioCtx.decodeAudioData(ab); })
      .then(function (buf) { warnBuffer = buf; })
      .catch(function () { warnLoading = false; });
  }
  function loadSeatSound() {
    if (!audioCtx) return;
    seatLoading = true;
    fetch("assets/seat.mp3").then(function (r) { return r.arrayBuffer(); })
      .then(function (ab) { return audioCtx.decodeAudioData(ab); })
      .then(function (buf) { seatBuffer = buf; })
      .catch(function () { seatLoading = false; });
  }
  function loadLeaveSound() {
    if (!audioCtx) return;
    leaveLoading = true;
    fetch("assets/roomleave.mp3").then(function (r) { return r.arrayBuffer(); })
      .then(function (ab) { return audioCtx.decodeAudioData(ab); })
      .then(function (buf) { leaveBuffer = buf; })
      .catch(function () { leaveLoading = false; });
  }
  function loadHitSound() {
    if (!audioCtx) return;
    hitLoading = true;
    fetch("assets/hit.mp3").then(function (r) { return r.arrayBuffer(); })
      .then(function (ab) { return audioCtx.decodeAudioData(ab); })
      .then(function (buf) { hitBuffer = buf; })
      .catch(function () { hitLoading = false; });
  }
  function loadAlkRouletteSound() {
    if (!audioCtx) return;
    alkRouletteLoading = true;
    fetch("assets/alkkagi-roulette.mp3").then(function (r) { return r.arrayBuffer(); })
      .then(function (ab) { return audioCtx.decodeAudioData(ab); })
      .then(function (buf) { alkRouletteBuffer = buf; })
      .catch(function () { alkRouletteLoading = false; });
  }
  function playAlkRouletteTick() {
    if (soundMuted || !audioCtx || !alkRouletteBuffer) return;
    var src = audioCtx.createBufferSource();
    var gain = audioCtx.createGain();
    src.buffer = alkRouletteBuffer;
    gain.gain.value = 0.72;
    src.connect(gain); gain.connect(audioCtx.destination); src.start();
  }
  function playHit(strength) {
    if (soundMuted || !audioCtx || !hitBuffer) return;
    if (!isAlkFamily(curGame)) return;
    if (strength < 1.2) return;
    var now = Date.now(); if (now - lastHitAt < 35) return; lastHitAt = now;
    var t = Math.min(1, strength / 18);
    var src = audioCtx.createBufferSource(); src.buffer = hitBuffer;
    var g = audioCtx.createGain(); g.gain.value = 0.35 + 0.65 * t;
    src.playbackRate.value = 0.92 + 0.28 * t;
    src.connect(g); g.connect(audioCtx.destination); src.start();
  }
  function playSample(buf) {
    if (soundMuted || !audioCtx || !buf) return;
    var src = audioCtx.createBufferSource();
    src.buffer = buf; src.connect(audioCtx.destination); src.start();
  }
  function playRoomEnter() { playSample(inoutBuffer); lastRoomSoundAt = Date.now(); }
  function playRoomLeave() { playSample(leaveBuffer); lastRoomSoundAt = Date.now(); }
  function maybeSeatSound() {
    var ns = G.seats || { black: null, white: null };
    var settled = joinedAt && Date.now() - joinedAt > 2000;
    if (settled && seatSoundArmed) {
      var sat = (ns.black && ns.black !== prevSeats.black) || (ns.white && ns.white !== prevSeats.white);
      if (sat && isOmokFamily(curGame) && Date.now() - lastRoomSoundAt > 400) playSample(seatBuffer);
    }
    prevSeats = { black: ns.black, white: ns.white };
    seatSoundArmed = true;
  }
  function silentWavUri(seconds) {
    var sr = 8000, n = Math.floor(sr * seconds), total = 44 + n * 2;
    var b = new ArrayBuffer(total), v = new DataView(b);
    function ws(o, s) { for (var i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); }
    ws(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); ws(8, "WAVE"); ws(12, "fmt ");
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    ws(36, "data"); v.setUint32(40, n * 2, true);
    var u = new Uint8Array(b), bin = "";
    for (var i = 0; i < u.length; i++) bin += String.fromCharCode(u[i]);
    return "data:audio/wav;base64," + btoa(bin);
  }
  function unlockSilentSwitch() {
    try {
      if (!silenceEl) {
        silenceEl = document.createElement("audio");
        silenceEl.id = "silence-el";
        silenceEl.setAttribute("playsinline", "");
        silenceEl.setAttribute("webkit-playsinline", "");
        silenceEl.loop = true;
        silenceEl.style.display = "none";
        silenceEl.src = silentWavUri(1);
        document.body.appendChild(silenceEl);
      }
      var p = silenceEl.play();
      if (p && p.catch) p.catch(function () {});
    } catch (e) {}
  }
  function loadStoneSound() {
    if (!audioCtx) return;
    stoneLoading = true;
    fetch("assets/stone.mp3").then(function (r) { return r.arrayBuffer(); })
      .then(function (ab) { return audioCtx.decodeAudioData(ab); })
      .then(function (buf) { stoneBuffer = buf; })
      .catch(function () { stoneLoading = false; });
  }
  function playStone() {
    if (soundMuted || !audioCtx) return;
    if (stoneBuffer) {
      var src = audioCtx.createBufferSource();
      src.buffer = stoneBuffer;
      src.connect(audioCtx.destination);
      src.start();
      return;
    }
    var t = audioCtx.currentTime;
    var osc = audioCtx.createOscillator(), g = audioCtx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(1150, t);
    osc.frequency.exponentialRampToValueAtTime(380, t + 0.06);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.32, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
    osc.connect(g); g.connect(audioCtx.destination);
    osc.start(t); osc.stop(t + 0.1);
    var len = Math.floor(audioCtx.sampleRate * 0.03);
    var buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate), d = buf.getChannelData(0);
    for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    var noise = audioCtx.createBufferSource(); noise.buffer = buf;
    var hp = audioCtx.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 1600;
    var ng = audioCtx.createGain(); ng.gain.value = 0.18;
    noise.connect(hp); hp.connect(ng); ng.connect(audioCtx.destination);
    noise.start(t); noise.stop(t + 0.03);
  }
  function stoneCount() {
    var n = 0;
    for (var r = 0; r < SIZE; r++) for (var c = 0; c < SIZE; c++) if (G.board[r][c]) n++;
    return n;
  }

  // ---------- 규칙 ----------
  function ruleDiagram(title, desc, cells, mark) {
    var n = 5, cell = 26, pad = 13, w = pad * 2 + cell * (n - 1);
    var s = '<div class="rule-item"><svg viewBox="0 0 ' + w + ' ' + w + '" class="rule-svg"><rect x="0" y="0" width="' + w + '" height="' + w + '" fill="#D8AA63" rx="6"/><g stroke="#9A7B45" stroke-width="1">';
    for (var i = 0; i < n; i++) { var q = pad + i * cell; s += '<line x1="' + pad + '" y1="' + q + '" x2="' + (w - pad) + '" y2="' + q + '"/><line x1="' + q + '" y1="' + pad + '" x2="' + q + '" y2="' + (w - pad) + '"/>'; }
    s += '</g>';
    for (var k = 0; k < cells.length; k++) {
      var cx = pad + cells[k][1] * cell, cy = pad + cells[k][0] * cell;
      var col = cells[k][2] === 1 ? "#1A1A1A" : "#F7F7F2", st = cells[k][2] === 1 ? "#000" : "#B9B4A6";
      s += '<circle cx="' + cx + '" cy="' + cy + '" r="10" fill="' + col + '" stroke="' + st + '"/>';
    }
    if (mark) {
      var mx = pad + mark[1] * cell, my = pad + mark[0] * cell;
      s += '<line x1="' + (mx - 7) + '" y1="' + (my - 7) + '" x2="' + (mx + 7) + '" y2="' + (my + 7) + '" stroke="#D23B3B" stroke-width="3"/><line x1="' + (mx + 7) + '" y1="' + (my - 7) + '" x2="' + (mx - 7) + '" y2="' + (my + 7) + '" stroke="#D23B3B" stroke-width="3"/>';
    }
    s += '</svg><div class="rule-desc"><b>' + title + '</b><br>' + desc + '</div></div>';
    return s;
  }
  function buildRules() {
    var html = '<p class="rule-intro">기본은 <b>먼저 5개를 나란히</b> 놓으면 이깁니다. 흑(선공)에게만 아래 3가지 <b class="red">금수</b>(둘 수 없는 자리)가 있어요. 판에서 <span class="red">✕</span>로 표시됩니다.</p>';
    html += ruleDiagram("삼삼 (3·3) 금지", "열린 3을 두 방향으로 동시에 만드는 자리.", [[2, 1, 1], [2, 3, 1], [1, 2, 1], [3, 2, 1]], [2, 2]);
    html += ruleDiagram("사사 (4·4) 금지", "한 수로 서로 다른 4를 둘 이상 만드는 자리. 같은 줄에서 생기는 4·4도 금수예요.", [[2, 0, 1], [2, 1, 1], [2, 3, 1], [0, 2, 1], [1, 2, 1], [3, 2, 1]], [2, 2]);
    html += ruleDiagram("장목 (6목 이상) 금지", "6개 넘게 이어지면 승리가 아니라 금수. 정확히 5개여야 승리.", [[2, 0, 1], [2, 1, 1], [2, 3, 1], [2, 4, 1]], [2, 2]);
    html += '<p class="rule-foot">백은 이런 제한이 없습니다.</p>';
    if ($("rules-title")) $("rules-title").textContent = "렌주 오목 규칙";
    $("rules-body").innerHTML = html;
  }
  function buildAlkRules() {
    if ($("rules-title")) $("rules-title").textContent = "알까기 규칙";
    var html = '<p class="rule-intro">바둑알을 손가락으로 <b>튕겨</b> 상대 알을 판 밖으로 쳐내는 게임입니다.</p>';
    html += '<p class="rule-foot" style="text-align:left;line-height:1.8">'
      + '· 내 차례에 <b>내 알 하나</b>를 당겼다 놓아 튕깁니다.<br>'
      + '· <b>상대 알</b>을 판 밖으로 쳐내면 그 알은 사라집니다.<br>'
      + '· <b>내 알</b>이 판 밖으로 나가도 사라집니다(손해).<br>'
      + '· 한 번에 두 개 이상 쳐낼 수도 있어요.<br>'
      + '· <b>상대 알이 다 나가면 승리</b>.</p>';
    $("rules-body").innerHTML = html;
  }
  function buildTerrRules() {
    if ($("rules-title")) $("rules-title").textContent = "점령전 규칙";
    var html = '<p class="rule-intro">가운데 <b>과녁</b> 중심에 가깝게 내 알을 튕겨 붙이는 게임입니다.</p>';
    html += '<p class="rule-foot" style="text-align:left;line-height:1.8">'
      + '· 내 차례에 바깥 선에서 알을 놓고, 과녁 쪽으로 당겼다 놓아 튕깁니다.<br>'
      + '· 과녁에 가까울수록 높은 점수 — <b>가운데 3점 · 중간 고리 2점 · 바깥 고리 1점</b>.<br>'
      + '· 컬링처럼 상대 알을 밀어내거나 밀고 들어가 자리를 차지할 수 있어요.<br>'
      + '· 흑·백이 알을 다 쓰면 <b>알들의 총점이 높은 쪽이 승리</b>.<br>'
      + '· 백이 마지막에 던져 유리하므로, 공정하게 <b>흑에게 덤 +' + TERR_KOMI + '점</b>을 더해 계산합니다.</p>';
    $("rules-body").innerHTML = html;
  }
  function showRules(game) {
    var ctrl = gameController(game);
    if (ctrl && ctrl.rules) {
      var content = ctrl.rules();
      if ($("rules-title")) $("rules-title").textContent = content.title || (gameName(game) + " 규칙");
      $("rules-body").innerHTML = content.html || "";
    } else if (game === "alk") buildAlkRules();
    else if (game === "terr") buildTerrRules();
    else buildRules();
    openModal("rules-modal");
  }
  function showHoldemHands() {
    var ctrl = gameController("holdem");
    if (ctrl && ctrl.handRankings) {
      var content = ctrl.handRankings();
      if ($("rules-title")) $("rules-title").textContent = content.title || "홀덤 족보";
      $("rules-body").innerHTML = content.html || "";
      openModal("rules-modal");
      return;
    }
    showRules("holdem");
  }

  // ---------- 이벤트 ----------
  function openModal(id) { $(id).classList.remove("hidden"); }
  function catchRewardCatalog() {
    return window.CatchMindLevels && Array.isArray(window.CatchMindLevels.REWARD_CATALOG)
      ? window.CatchMindLevels.REWARD_CATALOG.slice()
      : [];
  }
  function catchBoardFrameCatalog() {
    var kind = window.CatchMindLevels && window.CatchMindLevels.REWARD_KINDS
      ? window.CatchMindLevels.REWARD_KINDS.BOARD_FRAME
      : "board_frame";
    return catchRewardCatalog().filter(function (reward) {
      return reward && reward.kind === kind && reward.asset;
    }).sort(function (a, b) {
      return (Number(a.order) || 0) - (Number(b.order) || 0);
    });
  }
  function catchBoardFrameById(rewardId) {
    var frames = catchBoardFrameCatalog();
    for (var i = 0; i < frames.length; i++) {
      if (frames[i].id === rewardId) return frames[i];
    }
    return null;
  }
  function catchFrameStorageKey() {
    return CATCH_BOARD_FRAME_STORAGE_PREFIX + encodeURIComponent(String(me.nick || "guest"));
  }
  function readStoredCatchBoardFrame() {
    try {
      var saved = JSON.parse(localStorage.getItem(catchFrameStorageKey()) || "null");
      return saved && saved.version === 1 && catchBoardFrameById(saved.boardFrameId)
        ? saved.boardFrameId
        : "";
    } catch (e) {
      return "";
    }
  }
  function storeCatchBoardFrame(rewardId) {
    try {
      localStorage.setItem(catchFrameStorageKey(), JSON.stringify({
        version: 1,
        boardFrameId: rewardId
      }));
    } catch (e) {}
  }
  function showCatchBoardFrame(rewardId) {
    var image = $("catch-board-frame");
    if (!rewardId) {
      if (image) {
        image.classList.add("hidden");
        image.removeAttribute("src");
        image.removeAttribute("data-catch-frame-id");
      }
      return true;
    }
    var reward = catchBoardFrameById(rewardId);
    if (!reward) return false;
    if (image && image.getAttribute("data-catch-frame-id") !== reward.id) {
      image.src = localAssetUrl(reward.asset);
      image.setAttribute("data-catch-frame-id", reward.id);
    }
    if (image) image.classList.remove("hidden");
    return true;
  }
  function applyCatchBoardFrame(rewardId) {
    if (!rewardId) {
      catchSelectedBoardFrameId = "";
      return showCatchBoardFrame("");
    }
    var reward = catchBoardFrameById(rewardId);
    if (!reward) return false;
    catchSelectedBoardFrameId = reward.id;
    return showCatchBoardFrame(reward.id);
  }
  function syncCatchBoardFrameTurn() {
    if (window.CatchMind && CatchMind.boardFrameChanged) CatchMind.boardFrameChanged();
  }
  function publishCatchPersonalState() {
    if (netMode && curRoomId && (curRoomGame === "catchmind" || curGame === "catchmind")
        && window.Net && Net.track) {
      Net.track(myMetaObj(null));
    }
    if (lobbyMode && window.Net && Net.trackLobby) {
      Net.trackLobby(myMetaObj(lobbyViewingValue(curRoomId || null, curRoomGame)));
    }
    syncCatchBoardFrameTurn();
  }
  function publishCatchBoardFrameSelection() {
    publishCatchPersonalState();
  }
  function prepareCatchPersonalState() {
    if (catchPersonalProfileNick !== me.nick) {
      catchPersonalProfile = null;
      catchPersonalProfileRequest = null;
      catchPersonalProfileNick = me.nick;
    }
    applyCatchBoardFrame(readStoredCatchBoardFrame());
  }
  function isCatchCosmeticsPreview() {
    return document.body.classList.contains("catch-preview-mode");
  }
  function catchPersonalLevel() {
    if (isCatchCosmeticsPreview()) return 100;
    var value = catchPersonalProfile && catchPersonalProfile.profile
      ? Number(catchPersonalProfile.profile.level)
      : 1;
    return Math.max(1, Math.min(100, Math.floor(value) || 1));
  }
  function catchRewardUnlocked(reward) {
    return !!reward && Number(reward.level) <= catchPersonalLevel();
  }
  function catchEquippedFrameFromProfile(profileResult) {
    var equipped = profileResult && profileResult.profile && profileResult.profile.equipped;
    return equipped && catchBoardFrameById(equipped.boardFrame) ? equipped.boardFrame : "";
  }
  function loadCatchPersonalProfile(force) {
    if (isCatchCosmeticsPreview()) {
      catchPersonalProfileNick = me.nick;
      catchPersonalProfile = {
        ok: true,
        profile: {
          nickname: me.nick,
          level: 100,
          equipped: { boardFrame: catchSelectedBoardFrameId }
        },
        unlocks: catchRewardCatalog().map(function (reward) { return { reward_id: reward.id }; })
      };
      return Promise.resolve(catchPersonalProfile);
    }
    if (!force && catchPersonalProfile && catchPersonalProfileNick === me.nick) {
      return Promise.resolve(catchPersonalProfile);
    }
    if (catchPersonalProfileRequest) {
      if (!force) return catchPersonalProfileRequest;
      return catchPersonalProfileRequest.then(function () {
        return loadCatchPersonalProfile(true);
      });
    }
    if (!window.Db || !Db.getCatchmindProfile || !me.nick || !sessionAuthHash) {
      return Promise.resolve({ ok: false, reason: "unavailable" });
    }
    var requestedNick = me.nick;
    catchPersonalProfileRequest = Promise.resolve(Db.getCatchmindProfile({
      nick: requestedNick,
      hash: sessionAuthHash
    })).then(function (result) {
      if (requestedNick !== me.nick) return { ok: false, reason: "account_changed" };
      if (result && result.ok && result.profile) {
        catchPersonalProfileNick = requestedNick;
        catchPersonalProfile = result;
        var equippedId = catchEquippedFrameFromProfile(result);
        applyCatchBoardFrame(equippedId);
        storeCatchBoardFrame(equippedId);
        publishCatchPersonalState();
      }
      return result || { ok: false, reason: "invalid_response" };
    }).catch(function () {
      return { ok: false, reason: "network" };
    }).then(function (result) {
      catchPersonalProfileRequest = null;
      return result;
    });
    return catchPersonalProfileRequest;
  }
  function renderCatchPersonalRewards() {
    var level = catchPersonalLevel();
    if ($("catch-personal-level")) $("catch-personal-level").textContent = "LV " + level;
    if ($("catch-personal-nick")) $("catch-personal-nick").textContent = (me.nick || "내") + "님의 보상";
    var catalog = catchRewardCatalog();
    var unlockedCount = catalog.filter(catchRewardUnlocked).length;
    if ($("catch-personal-reward-count")) {
      $("catch-personal-reward-count").textContent = unlockedCount + " / " + catalog.length + " 획득";
    }
    var box = $("catch-personal-reward-list");
    if (!box) return;
    if (!catalog.length) {
      box.innerHTML = '<p class="activity-log-empty">보상 정보를 불러올 수 없어요.</p>';
      return;
    }
    var grouped = Object.create(null);
    var levels = [];
    catalog.forEach(function (reward) {
      var rewardLevel = Number(reward.level) || 1;
      if (!grouped[rewardLevel]) {
        grouped[rewardLevel] = [];
        levels.push(rewardLevel);
      }
      grouped[rewardLevel].push(reward);
    });
    levels.sort(function (a, b) { return a - b; });
    box.innerHTML = levels.map(function (rewardLevel) {
      var rewards = grouped[rewardLevel];
      var unlocked = rewardLevel <= level;
      var items = rewards.map(function (reward) {
        var icon = '<span class="catch-reward-item-icon frame"><img src="' + esc(localAssetUrl(reward.asset)) + '" alt=""></span>';
        return '<div class="catch-reward-item">' + icon
          + '<strong>' + esc(reward.name) + '</strong>'
          + '<span class="catch-reward-state">' + (unlocked ? "획득" : "예정") + '</span></div>';
      }).join("");
      return '<section class="catch-reward-level-row' + (unlocked ? " unlocked" : "") + '">'
        + '<span class="catch-reward-level-badge">LV ' + rewardLevel + '</span>'
        + '<div class="catch-reward-level-items">' + items + '</div></section>';
    }).join("");
  }
  function renderCatchBoardFramePicker() {
    var frames = catchBoardFrameCatalog();
    var level = catchPersonalLevel();
    if ($("catch-frame-picker-level")) $("catch-frame-picker-level").textContent = "현재 LV " + level;
    var box = $("catch-frame-picker-grid");
    if (!box) return;
    var defaultSelected = !catchSelectedBoardFrameId;
    var defaultCard = '<button class="catch-frame-card catch-frame-default ' + (defaultSelected ? "selected" : "") + '"'
      + ' type="button" data-catch-frame-id="" aria-pressed="' + (defaultSelected ? "true" : "false") + '"'
      + ' aria-label="기본 그림판, 테두리 없음, 선택 가능">'
      + '<span class="catch-frame-preview" aria-hidden="true"></span>'
      + '<span class="catch-frame-card-copy"><strong>기본</strong><small>' + (defaultSelected ? "선택됨" : "테두리 없음") + '</small></span>'
      + '</button>';
    box.innerHTML = defaultCard + frames.map(function (reward) {
      var unlocked = catchRewardUnlocked(reward);
      var selected = reward.id === catchSelectedBoardFrameId;
      var name = String(reward.name || "").replace(/\s*그림판 테두리$/, "");
      var badge = selected ? "선택됨" : "LV " + reward.level;
      return '<button class="catch-frame-card ' + (reward.tier === "high" ? "high " : "") + (selected ? "selected" : "") + '"'
        + ' type="button" data-catch-frame-id="' + esc(reward.id) + '" aria-pressed="' + (selected ? "true" : "false") + '"'
        + ' aria-label="' + esc(name) + ', 레벨 ' + reward.level + (unlocked ? ", 선택 가능" : ", 잠김") + '"'
        + (unlocked ? "" : " disabled") + '>'
        + '<span class="catch-frame-card-number">' + reward.order + '</span>'
        + (unlocked ? "" : '<span class="catch-frame-card-lock">🔒 LV ' + reward.level + '</span>')
        + '<span class="catch-frame-preview"><img src="' + esc(localAssetUrl(reward.asset)) + '" alt=""></span>'
        + '<span class="catch-frame-card-copy"><strong>' + esc(name) + '</strong><small>' + badge + '</small></span>'
        + '</button>';
    }).join("");
  }
  function selectCatchBoardFrame(rewardId) {
    var reward = catchBoardFrameById(rewardId);
    var isDefault = !rewardId;
    if (!isDefault && (!reward || !catchRewardUnlocked(reward))) {
      toast("레벨 " + (reward ? reward.level : "") + "에 받을 수 있는 스킨이에요.");
      return;
    }
    var previousId = catchSelectedBoardFrameId;
    applyCatchBoardFrame(isDefault ? "" : reward.id);
    storeCatchBoardFrame(catchSelectedBoardFrameId);
    publishCatchBoardFrameSelection();
    renderCatchBoardFramePicker();
    renderCatchPersonalRewards();
    if (isCatchCosmeticsPreview()) {
      toast(isDefault ? "기본 그림판 적용 완료" : reward.name.replace(/\s*그림판 테두리$/, "") + " 적용 완료");
      return;
    }
    if (!window.Db || !Db.equipCatchmindReward || !sessionAuthHash) {
      toast("이 기기에 임시로 적용했어요.");
      return;
    }
    Promise.resolve(Db.equipCatchmindReward({
      nick: me.nick,
      hash: sessionAuthHash
    }, "board_frame", isDefault ? "" : reward.id)).then(function (result) {
      if (result && result.ok) {
        catchPersonalProfile = result;
        catchPersonalProfileNick = me.nick;
        renderCatchBoardFramePicker();
        renderCatchPersonalRewards();
        toast(isDefault ? "기본 그림판으로 바꿨어요." : "그림판 배경을 바꿨어요.");
        return;
      }
      if (result && (result.reason === "locked_reward" || result.reason === "auth" || result.reason === "equip")) {
        applyCatchBoardFrame(previousId);
        storeCatchBoardFrame(catchSelectedBoardFrameId);
        publishCatchBoardFrameSelection();
        renderCatchBoardFramePicker();
        toast("아직 획득하지 않은 스킨이에요.");
        return;
      }
      toast("서버 연결 전까지 이 기기에 임시 적용돼요.");
    }).catch(function () {
      toast("서버 연결 전까지 이 기기에 임시 적용돼요.");
    });
  }
  function openCatchBoardFramePicker() {
    prepareCatchPersonalState();
    syncCatchBoardFrameTurn();
    renderCatchBoardFramePicker();
    openModal("catch-frame-picker-modal");
    loadCatchPersonalProfile(false).then(function () {
      renderCatchBoardFramePicker();
      renderCatchPersonalRewards();
    });
  }
  function openCatchPersonalRewards() {
    if ($("menu-main")) $("menu-main").classList.add("hidden");
    if ($("menu-rules")) $("menu-rules").classList.add("hidden");
    if ($("menu-catch-rewards")) $("menu-catch-rewards").classList.remove("hidden");
    if ($("menu-title")) $("menu-title").textContent = "내 레벨 보상";
    renderCatchPersonalRewards();
    loadCatchPersonalProfile(false).then(renderCatchPersonalRewards);
  }
  function lobbyToy(id) {
    var family = gameFamily(id);
    if (family === "relay") family = "catchmind";
    return '<i aria-hidden="true" class="dn-toy toy-' + esc(family) + '"></i>';
  }
  function renderLobbyGames() {
    var tiles = $("lobby").querySelectorAll(".dn-tile");
    tiles.forEach(function (button) {
      var id = button.dataset.game;
      button.hidden = !canSeeGame(id) || !canSelectGame(id);
    });
    $("lobby").querySelector(".dn-solo").hidden = !Array.from(tiles).some(function (b) { return !b.hidden; });
    var createIds = window.GameCatalog
      ? GameCatalog.order.filter(function (id) { return id !== "alk_terr"; })
      : ["omok", "alk", "territory", "relay", "catchmind", "holdem"];
    var catchIndex = createIds.indexOf("catchmind");
    var territoryIndex = createIds.indexOf("territory");
    if (catchIndex >= 0 && territoryIndex >= 0) {
      createIds[catchIndex] = "territory";
      createIds[territoryIndex] = "catchmind";
    }
    var ids = visibleGameIds(createIds).filter(canSelectGame).filter(function (id) {
      var def = gameDef(id);
      return !(def && def.solo);
    });
    $("lobby-games").innerHTML = ids.map(function (id) {
      var label = id === "holdem" ? "홀덤" : gameName(id);
      return '<button class="dn-game" type="button" data-game="' + id + '">'
        + lobbyToy(id) + '<span>' + esc(label) + '</span></button>';
    }).join("");
  }
  function showCreateRoomStep(step) {
    if (step === "alk-mode" && !ENABLE_ALK_TERRITORY) step = "game";
    var gameStep = $("create-game-step"), modeStep = $("create-alk-mode-step");
    var holdemStep = $("create-holdem-mode-step");
    if (gameStep) gameStep.classList.toggle("hidden", step !== "game");
    if (modeStep) modeStep.classList.toggle("hidden", step !== "alk-mode");
    if (holdemStep) holdemStep.classList.toggle("hidden", step !== "holdem-mode");
  }
  function renderCreateAlkMode(selected) {
    selected = selected === "alk_terr" ? "alk_terr" : "alk";
    var box = $("create-alk-mode");
    if (box) {
      var cards = box.querySelectorAll(".create-mode-card");
      for (var i = 0; i < cards.length; i++) {
        var active = cards[i].getAttribute("data-game") === selected;
        cards[i].classList.toggle("active", active);
        cards[i].setAttribute("aria-pressed", active ? "true" : "false");
      }
    }
    if ($("create-mode-confirm")) $("create-mode-confirm").textContent = (selected === "alk_terr" ? "점령전" : "일반") + " 방 만들기";
    return selected;
  }
  function formatHoldemAsset(value) {
    return Math.max(0, Math.floor(Number(value) || 0)).toLocaleString("ko-KR") + "원";
  }
  var HOLDEM_ASSET_RECORD_STORAGE_KEY = "dongne_holdem_asset_records_v1";
  function holdemAssetDateKey(now) {
    var date = new Date((now || Date.now()) + 9 * 60 * 60 * 1000);
    return date.toISOString().slice(0, 10);
  }
  function holdemAssetRecordNick(nick) {
    return String(nick || "").trim().slice(0, 40);
  }
  function hasHoldemAssetAmount(value) {
    return value !== null && value !== undefined && value !== "" && Number.isFinite(Number(value));
  }
  function readHoldemAssetRecords() {
    try {
      var parsed = JSON.parse(localStorage.getItem(HOLDEM_ASSET_RECORD_STORAGE_KEY) || "{}");
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch (e) {
      return {};
    }
  }
  function writeHoldemAssetRecords(records) {
    try { localStorage.setItem(HOLDEM_ASSET_RECORD_STORAGE_KEY, JSON.stringify(records)); }
    catch (e) {}
  }
  function holdemAssetRecordKey(nick, dateKey) {
    return holdemAssetRecordNick(nick) + "::" + String(dateKey || holdemAssetDateKey());
  }
  function pruneHoldemAssetRecords(records, nick) {
    var prefix = holdemAssetRecordNick(nick) + "::";
    var keys = Object.keys(records).filter(function (key) { return key.indexOf(prefix) === 0; }).sort();
    while (keys.length > 31) delete records[keys.shift()];
  }
  function recordHoldemAssetSnapshot(nick, totalAssets) {
    nick = holdemAssetRecordNick(nick);
    if (!nick || !hasHoldemAssetAmount(totalAssets)) return null;
    var amount = Math.max(0, Math.floor(Number(totalAssets)));
    var dateKey = holdemAssetDateKey();
    var records = readHoldemAssetRecords();
    var key = holdemAssetRecordKey(nick, dateKey);
    var now = Date.now();
    var record = records[key];
    if (!record || !Number.isFinite(Number(record.startAssets))) {
      record = {
        nick: nick,
        date: dateKey,
        startAssets: amount,
        currentAssets: amount,
        highAssets: amount,
        lowAssets: amount,
        firstSeenAt: now,
        updatedAt: now
      };
    } else {
      record.currentAssets = amount;
      record.highAssets = Math.max(Math.floor(Number(record.highAssets) || amount), amount);
      record.lowAssets = Math.min(Math.floor(Number(record.lowAssets) || amount), amount);
      record.updatedAt = now;
    }
    records[key] = record;
    pruneHoldemAssetRecords(records, nick);
    writeHoldemAssetRecords(records);
    return record;
  }
  function holdemAssetRecordForToday(nick) {
    var records = readHoldemAssetRecords();
    return records[holdemAssetRecordKey(nick, holdemAssetDateKey())] || null;
  }
  function signedHoldemAsset(value) {
    var amount = Math.floor(Number(value) || 0);
    if (amount > 0) return "+" + formatHoldemAsset(amount);
    if (amount < 0) return "-" + formatHoldemAsset(Math.abs(amount));
    return "0원";
  }
  function setHoldemAssetRecordText(id, value) {
    var node = $(id);
    if (node) node.textContent = value;
  }
  function renderHoldemAssetRecordDialog(nick, totalAssets) {
    var record = hasHoldemAssetAmount(totalAssets)
      ? recordHoldemAssetSnapshot(nick, totalAssets)
      : holdemAssetRecordForToday(nick);
    var summary = $("holdem-asset-record-summary") || document.querySelector(".holdem-asset-record-summary");
    if (summary) {
      summary.classList.remove("is-plus", "is-minus");
    }
    if (!record) {
      setHoldemAssetRecordText("holdem-asset-record-date", "오늘 기준");
      setHoldemAssetRecordText("holdem-asset-record-net", "확인 필요");
      setHoldemAssetRecordText("holdem-asset-record-start", "-");
      setHoldemAssetRecordText("holdem-asset-record-current", "-");
      setHoldemAssetRecordText("holdem-asset-record-win", "0원");
      setHoldemAssetRecordText("holdem-asset-record-loss", "0원");
      setHoldemAssetRecordText("holdem-asset-record-note", "총자산을 불러오면 오늘 기록이 시작됩니다.");
      return;
    }
    var start = Math.max(0, Math.floor(Number(record.startAssets) || 0));
    var current = Math.max(0, Math.floor(Number(record.currentAssets) || start));
    var net = current - start;
    var won = Math.max(0, net);
    var lost = Math.max(0, -net);
    setHoldemAssetRecordText("holdem-asset-record-date", record.date + " 오늘 기준");
    setHoldemAssetRecordText("holdem-asset-record-net", signedHoldemAsset(net));
    setHoldemAssetRecordText("holdem-asset-record-start", formatHoldemAsset(start));
    setHoldemAssetRecordText("holdem-asset-record-current", formatHoldemAsset(current));
    setHoldemAssetRecordText("holdem-asset-record-win", formatHoldemAsset(won));
    setHoldemAssetRecordText("holdem-asset-record-loss", formatHoldemAsset(lost));
    setHoldemAssetRecordText("holdem-asset-record-note", "오늘 처음 확인한 총자산을 기준으로 이 기기에 저장합니다.");
    if (summary && net !== 0) summary.classList.add(net > 0 ? "is-plus" : "is-minus");
  }
  function openHoldemAssetRecordDialog(nick, totalAssets) {
    renderHoldemAssetRecordDialog(nick || me.nick, totalAssets);
    var backdrop = $("holdem-asset-record-backdrop");
    if (!backdrop) return;
    backdrop.classList.remove("hidden");
    backdrop.setAttribute("aria-hidden", "false");
  }
  function closeHoldemAssetRecordDialog() {
    var backdrop = $("holdem-asset-record-backdrop");
    if (!backdrop) return;
    backdrop.classList.add("hidden");
    backdrop.setAttribute("aria-hidden", "true");
  }
  window.HoldemAssetRecords = {
    record: recordHoldemAssetSnapshot,
    open: openHoldemAssetRecordDialog,
    close: closeHoldemAssetRecordDialog
  };
  var holdemAssetRankingRequestSeq = 0;
  var holdemAssetRankingDetailSeq = 0;
  function normalizeHoldemAssetRankingRow(value) {
    if (!value || typeof value !== "object") return null;
    var nickname = String(value.nickname || "").trim().slice(0, 40);
    var rank = Math.floor(Number(value.rank));
    var totalAssets = Math.floor(Number(value.totalAssets));
    if (!nickname || !Number.isFinite(rank) || rank < 1 ||
        !Number.isFinite(totalAssets) || totalAssets < 0) return null;
    return {
      nickname: nickname,
      rank: rank,
      totalAssets: totalAssets,
      todayNet: Math.floor(Number(value.todayNet) || 0)
    };
  }
  function holdemAssetRankingPositionHtml(rank) {
    var medalClass = rank === 1
      ? " is-medal is-gold"
      : rank === 2
        ? " is-medal is-silver"
        : rank === 3
          ? " is-medal is-bronze"
          : "";
    return '<span class="holdem-asset-ranking-position' + medalClass + '">' + rank + '</span>';
  }
  function holdemAssetRankingTodayNetHtml(todayNet) {
    var amount = Math.floor(Number(todayNet) || 0);
    if (!amount) return '<small>오늘 손익 0원</small>';
    return '<small class="' + (amount > 0 ? "is-plus" : "is-minus") + '">' +
      '오늘 손익 ' + (amount > 0 ? "+" : "-") + formatHoldemAsset(Math.abs(amount)) + '</small>';
  }
  function signedHoldemAssetHtml(value) {
    var amount = Math.floor(Number(value) || 0);
    var cls = amount > 0 ? " is-plus" : amount < 0 ? " is-minus" : "";
    var label = amount > 0
      ? "+" + formatHoldemAsset(amount)
      : amount < 0
        ? "-" + formatHoldemAsset(Math.abs(amount))
        : "0원";
    return '<strong class="holdem-asset-ranking-signed' + cls + '">' + esc(label) + '</strong>';
  }
  function normalizeHoldemAssetRankingDetail(value) {
    if (!value || typeof value !== "object") return null;
    var nickname = String(value.nickname || "").trim().slice(0, 40);
    var rank = Math.floor(Number(value.rank));
    var totalAssets = Math.floor(Number(value.totalAssets));
    if (!nickname || !Number.isFinite(rank) || rank < 1 ||
        !Number.isFinite(totalAssets) || totalAssets < 0) return null;
    var sessions = Array.isArray(value.sessions) ? value.sessions : [];
    return {
      nickname: nickname,
      rank: rank,
      totalAssets: totalAssets,
      handCount: Math.max(0, Math.floor(Number(value.handCount) || 0)),
      totalWon: Math.max(0, Math.floor(Number(value.totalWon) || 0)),
      totalLost: Math.max(0, Math.floor(Number(value.totalLost) || 0)),
      totalNet: Math.floor(Number(value.totalNet) || 0),
      todayNet: Math.floor(Number(value.todayNet) || 0),
      sevenDayNet: Math.floor(Number(value.sevenDayNet) || 0),
      refillTotal: Math.max(0, Math.floor(Number(value.refillTotal) || 0)),
      refillCount: Math.max(0, Math.floor(Number(value.refillCount) || 0)),
      refillCountBaselineDate: String(value.refillCountBaselineDate || "").trim().slice(0, 20),
      refillToday: Math.max(0, Math.floor(Number(value.refillToday) || 0)),
      refillSevenDays: Math.max(0, Math.floor(Number(value.refillSevenDays) || 0)),
      initialGrantTotal: Math.max(0, Math.floor(Number(value.initialGrantTotal) || 0)),
      adjustmentTotal: Math.floor(Number(value.adjustmentTotal) || 0),
      recordedSince: String(value.recordedSince || "").trim().slice(0, 40),
      sessions: sessions.slice(0, 10).map(function (session) {
        session = session && typeof session === "object" ? session : {};
        return {
          date: String(session.date || "").trim().slice(0, 16),
          label: String(session.label || "링게임").trim().slice(0, 16),
          smallBlind: Math.max(0, Math.floor(Number(session.smallBlind) || 0)),
          bigBlind: Math.max(0, Math.floor(Number(session.bigBlind) || 0)),
          handCount: Math.max(0, Math.floor(Number(session.handCount) || 0)),
          netAmount: Math.floor(Number(session.netAmount) || 0),
          biggestWin: session.biggestWin && typeof session.biggestWin === "object" ? session.biggestWin : null,
          biggestLoss: session.biggestLoss && typeof session.biggestLoss === "object" ? session.biggestLoss : null
        };
      }).filter(function (session) { return session.handCount > 0; })
    };
  }
  function holdemRankingDateLabel(value) {
    var match = String(value || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!match) return "";
    return Number(match[2]) + "월 " + Number(match[3]) + "일";
  }
  function holdemRankingRecordedSince(value) {
    if (!value) return "";
    var date = new Date(value);
    if (isNaN(date.getTime())) return "";
    return date.getFullYear() + "년 " + (date.getMonth() + 1) + "월 " +
      date.getDate() + "일 " + activityPad(date.getHours()) + ":" +
      activityPad(date.getMinutes());
  }
  function holdemSessionHighlightHtml(title, item) {
    if (!item || typeof item !== "object") {
      return '<span class="holdem-asset-ranking-hand-note">' + esc(title) + ' 기록 없음</span>';
    }
    var amount = Math.floor(Number(item.amount) || 0);
    var handName = String(item.handName || "").trim().slice(0, 40);
    return '<span class="holdem-asset-ranking-hand-note">' + esc(title) + ' ' +
      signedHoldemAssetHtml(amount) +
      (handName ? '<em>' + esc(handName) + '</em>' : '<em>공개된 족보 없음</em>') +
      '</span>';
  }
  function setHoldemAssetRankingView(view) {
    var dialog = document.querySelector(".holdem-asset-ranking-dialog");
    var detailMode = view === "detail";
    if (dialog) dialog.classList.toggle("is-detail", detailMode);
    if ($("holdem-asset-ranking-title")) {
      $("holdem-asset-ranking-title").textContent = detailMode ? "플레이어 기록" : "자산 랭킹";
    }
  }
  function backToHoldemAssetRankingList() {
    setHoldemAssetRankingView("list");
    var detail = $("holdem-asset-ranking-detail");
    if (detail) {
      detail.classList.add("hidden");
      detail.innerHTML = "";
    }
  }
  function holdemAssetRankingBackHtml() {
    return '<div class="holdem-asset-ranking-detail-nav">' +
      '<button type="button" data-holdem-ranking-back>← 랭킹</button>' +
      '<span>상세 기록</span></div>';
  }
  function renderHoldemAssetRankingDetail(detail) {
    detail = normalizeHoldemAssetRankingDetail(detail);
    var box = $("holdem-asset-ranking-detail");
    if (!box) return;
    setHoldemAssetRankingView("detail");
    if (!detail) {
      box.classList.remove("hidden");
      box.innerHTML = holdemAssetRankingBackHtml() +
        '<p class="holdem-asset-ranking-status">최근 기록을 불러오지 못했습니다.</p>';
      return;
    }
    var recordedSince = holdemRankingRecordedSince(detail.recordedSince);
    var ledgerNote = '<div class="holdem-asset-ranking-ledger-note">' +
      '<span>시작 지급 ' + esc(formatHoldemAsset(detail.initialGrantTotal)) +
      ' · 보충칩 누적 ' + esc(formatHoldemAsset(detail.refillTotal)) +
      ' · 무료충전 ' + esc(detail.refillCount + "회") +
      (detail.refillCountBaselineDate ? ' (' + esc(detail.refillCountBaselineDate) + ' 기준)' : "") +
      ' · 오늘 ' + esc(formatHoldemAsset(detail.refillToday)) +
      ' · 7일 ' + esc(formatHoldemAsset(detail.refillSevenDays)) + '</span>' +
      (detail.adjustmentTotal
        ? '<span>기록 전·관리자 자산 조정 ' +
          signedHoldemAssetHtml(detail.adjustmentTotal) + '</span>'
        : "") +
      '<span>' + (recordedSince
        ? '게임 손익 집계 시작 ' + esc(recordedSince)
        : '아직 완료된 게임 기록이 없습니다.') + '</span>' +
      '<small>보충칩과 자산 조정은 게임 손익에서 제외됩니다.</small></div>';
    var sessionsHtml = detail.sessions.length
      ? detail.sessions.map(function (session) {
        var dateLabel = holdemRankingDateLabel(session.date);
        return '<details class="holdem-asset-ranking-session">' +
          '<summary><span>' + (dateLabel ? esc(dateLabel) + ' · ' : "") +
          esc(session.label) + ' ' +
          esc(formatHoldemAsset(session.smallBlind)) + '/' +
          esc(formatHoldemAsset(session.bigBlind)) + '</span><small>' +
          esc(session.handCount + "핸드") + '</small>' +
          signedHoldemAssetHtml(session.netAmount) + '</summary>' +
          '<div class="holdem-asset-ranking-session-hands">' +
          holdemSessionHighlightHtml("한 판 최고 승리", session.biggestWin) +
          holdemSessionHighlightHtml("한 판 최대 손실", session.biggestLoss) +
          '</div></details>';
      }).join("")
      : '<p class="holdem-asset-ranking-status">아직 완료된 게임 기록이 없습니다.</p>';
    box.classList.remove("hidden");
    box.innerHTML = holdemAssetRankingBackHtml() +
      '<div class="holdem-asset-ranking-detail-hero">' +
      holdemAssetRankingPositionHtml(detail.rank) +
      '<div><small>PLAYER</small><strong>' + esc(detail.nickname) + '</strong>' +
      '<em>' + esc(formatHoldemAsset(detail.totalAssets)) + '</em></div></div>' +
      '<div class="holdem-asset-ranking-metrics">' +
      '<span><small>현재 순위</small><strong>' + esc(detail.rank + "위") + '</strong></span>' +
      '<span><small>총자산</small><strong>' + esc(formatHoldemAsset(detail.totalAssets)) + '</strong></span>' +
      '<span><small>누적 딴 금액</small>' + signedHoldemAssetHtml(detail.totalWon) + '</span>' +
      '<span><small>누적 잃은 금액</small>' + signedHoldemAssetHtml(-detail.totalLost) + '</span>' +
      '<span><small>누적 순손익</small>' + signedHoldemAssetHtml(detail.totalNet) + '</span>' +
      '<span><small>전체 참여</small><strong>' + esc(detail.handCount + "핸드") + '</strong></span>' +
      '<span><small>무료충전 횟수</small><strong>' + esc(detail.refillCount + "회") + '</strong></span>' +
      '<span><small>오늘 게임손익</small>' + signedHoldemAssetHtml(detail.todayNet) + '</span>' +
      '<span><small>최근 7일 손익</small>' + signedHoldemAssetHtml(detail.sevenDayNet) + '</span>' +
      '</div>' + ledgerNote +
      '<div class="holdem-asset-ranking-session-title">최근 10개 경기 구간</div>' +
      sessionsHtml;
  }
  function showHoldemAssetRankingDetailStatus(message) {
    var box = $("holdem-asset-ranking-detail");
    if (!box) return;
    setHoldemAssetRankingView("detail");
    box.classList.remove("hidden");
    box.innerHTML = holdemAssetRankingBackHtml() +
      '<p class="holdem-asset-ranking-status">' + esc(message) + '</p>';
  }
  function loadHoldemAssetRankingDetail(targetNick) {
    targetNick = String(targetNick || "").trim().slice(0, 40);
    if (!targetNick) return;
    var requestSeq = ++holdemAssetRankingDetailSeq;
    showHoldemAssetRankingDetailStatus("최근 기록을 불러오는 중입니다.");
    if (!window.Db || typeof Db.getHoldemAssetRankingDetail !== "function" ||
        !me.nick || !sessionAuthHash) {
      showHoldemAssetRankingDetailStatus("최근 기록을 불러올 수 없습니다.");
      return;
    }
    Promise.resolve(Db.getHoldemAssetRankingDetail({
      nick: me.nick,
      hash: sessionAuthHash
    }, targetNick)).then(function (result) {
      if (requestSeq !== holdemAssetRankingDetailSeq) return;
      if (!result || !result.ok || !result.detail) {
        showHoldemAssetRankingDetailStatus("최근 기록이 아직 없습니다.");
        return;
      }
      renderHoldemAssetRankingDetail(result.detail);
    }, function () {
      if (requestSeq !== holdemAssetRankingDetailSeq) return;
      showHoldemAssetRankingDetailStatus("최근 기록을 불러오지 못했습니다.");
    });
  }
  function renderHoldemAssetRanking(ranking) {
    ranking = ranking && typeof ranking === "object" ? ranking : {};
    var rows = (Array.isArray(ranking.rows) ? ranking.rows : [])
      .map(normalizeHoldemAssetRankingRow)
      .filter(Boolean);
    var viewer = normalizeHoldemAssetRankingRow(ranking.viewer);
    var totalPlayers = Math.max(rows.length, Math.floor(Number(ranking.totalPlayers) || 0));
    var mine = $("holdem-asset-ranking-mine");
    if (mine) mine.classList.toggle("hidden", !viewer);
    if (viewer) {
      if ($("holdem-asset-ranking-mine-rank")) {
        $("holdem-asset-ranking-mine-rank").textContent =
          viewer.rank + "위" + (totalPlayers ? " / " + totalPlayers + "명" : "");
      }
      if ($("holdem-asset-ranking-mine-assets")) {
        $("holdem-asset-ranking-mine-assets").textContent =
          "총자산 " + formatHoldemAsset(viewer.totalAssets);
      }
    }
    var detail = $("holdem-asset-ranking-detail");
    if (detail) detail.classList.add("hidden");
    setHoldemAssetRankingView("list");
    var list = $("holdem-asset-ranking-list");
    if (!list) return;
    if (!rows.length) {
      list.innerHTML = '<p class="holdem-asset-ranking-status">아직 홀덤 자산 기록이 없습니다.</p>';
      return;
    }
    list.innerHTML = rows.map(function (row) {
      var isMe = row.nickname === me.nick;
      return '<button class="holdem-asset-ranking-row' + (isMe ? ' is-me' : '') +
        '" type="button" data-holdem-rank-nick="' + esc(row.nickname) + '" role="listitem">' +
        holdemAssetRankingPositionHtml(row.rank) +
        '<span class="holdem-asset-ranking-player"><strong>' + esc(row.nickname) +
        (isMe ? '<i class="holdem-asset-ranking-me-tag">나</i>' : '') + '</strong>' +
        holdemAssetRankingTodayNetHtml(row.todayNet) + '</span>' +
        '<strong class="holdem-asset-ranking-assets">' + formatHoldemAsset(row.totalAssets) + '</strong>' +
        '</button>';
    }).join("");
  }
  function showHoldemAssetRankingStatus(message) {
    var mine = $("holdem-asset-ranking-mine");
    if (mine) mine.classList.add("hidden");
    var list = $("holdem-asset-ranking-list");
    if (list) list.innerHTML = '<p class="holdem-asset-ranking-status">' + esc(message) + '</p>';
    var detail = $("holdem-asset-ranking-detail");
    if (detail) detail.classList.add("hidden");
    setHoldemAssetRankingView("list");
  }
  function closeHoldemAssetRanking() {
    holdemAssetRankingRequestSeq += 1;
    holdemAssetRankingDetailSeq += 1;
    backToHoldemAssetRankingList();
    var backdrop = $("holdem-asset-ranking-backdrop");
    if (!backdrop) return;
    backdrop.classList.add("hidden");
    backdrop.setAttribute("aria-hidden", "true");
  }
  function openHoldemAssetRanking(targetNick) {
    targetNick = String(targetNick || "").trim().slice(0, 40);
    var backdrop = $("holdem-asset-ranking-backdrop");
    if (!backdrop) return;
    backdrop.classList.remove("hidden");
    backdrop.setAttribute("aria-hidden", "false");
    backToHoldemAssetRankingList();
    showHoldemAssetRankingStatus("랭킹을 불러오는 중입니다.");
    var requestSeq = ++holdemAssetRankingRequestSeq;
    if (!window.Db || typeof Db.getHoldemAssetRanking !== "function" ||
        !me.nick || !sessionAuthHash) {
      showHoldemAssetRankingStatus("랭킹을 불러올 수 없습니다. 잠시 후 다시 시도해주세요.");
      return;
    }
    Promise.resolve(Db.getHoldemAssetRanking({
      nick: me.nick,
      hash: sessionAuthHash
    })).then(function (result) {
      var currentBackdrop = $("holdem-asset-ranking-backdrop");
      if (requestSeq !== holdemAssetRankingRequestSeq || !currentBackdrop ||
          currentBackdrop.classList.contains("hidden")) return;
      if (!result || !result.ok || !result.ranking) {
        showHoldemAssetRankingStatus("랭킹을 불러오지 못했습니다. 잠시 후 다시 시도해주세요.");
        return;
      }
      renderHoldemAssetRanking(result.ranking);
      if (targetNick) loadHoldemAssetRankingDetail(targetNick);
    }, function () {
      if (requestSeq !== holdemAssetRankingRequestSeq) return;
      showHoldemAssetRankingStatus("랭킹을 불러오지 못했습니다. 잠시 후 다시 시도해주세요.");
    });
  }
  function renderHoldemWalletControls(mode) {
    var availableBalance = holdemWalletProfile &&
      Number.isFinite(Number(holdemWalletProfile.balance))
      ? Math.max(0, Math.floor(Number(holdemWalletProfile.balance)))
      : null;
    var totalAssets = holdemWalletProfile &&
      Number.isFinite(Number(holdemWalletProfile.totalAssets))
      ? Math.max(0, Math.floor(Number(holdemWalletProfile.totalAssets)))
      : availableBalance;
    var tableBalance = holdemWalletProfile &&
      Number.isFinite(Number(holdemWalletProfile.tableBalance))
      ? Math.max(0, Math.floor(Number(holdemWalletProfile.tableBalance)))
      : 0;
    var refillsRemaining = holdemWalletProfile &&
      holdemWalletProfile.refillsRemainingToday != null &&
      Number.isFinite(Number(holdemWalletProfile.refillsRemainingToday))
      ? Math.max(0, Math.floor(Number(holdemWalletProfile.refillsRemainingToday)))
      : null;
    var lowBalance = mode === "ring" && totalAssets != null &&
      totalAssets < HOLDEM_FREE_REFILL_ASSET_LIMIT;
    var refillLimitReached = lowBalance && refillsRemaining === 0;
    var canFreeRefill = lowBalance && !holdemWalletPending && !refillLimitReached;
    var walletBox = $("create-holdem-wallet-balance")
      ? $("create-holdem-wallet-balance").closest(".create-holdem-wallet")
      : null;
    if (walletBox) walletBox.classList.toggle("can-refill", lowBalance || holdemWalletRefillPending);
    if ($("create-holdem-wallet-balance")) {
      $("create-holdem-wallet-balance").textContent = holdemWalletPending
        ? "불러오는 중"
        : holdemWalletRefillPending
          ? "충전 중"
        : totalAssets == null
          ? "확인할 수 없음"
          : formatHoldemAsset(totalAssets);
    }
    if ($("create-holdem-wallet-status")) {
      $("create-holdem-wallet-status").textContent = holdemWalletPending
        ? "서버에서 내 홀덤 자산을 확인하고 있어요."
        : totalAssets == null
          ? "서버 연결을 확인한 뒤 다시 시도해주세요."
          : holdemWalletRefillPending
            ? "무료충전을 처리하고 있어요."
          : refillLimitReached
            ? "오늘 무료충전 3회를 모두 사용했어요. 한국시간 자정에 다시 받을 수 있어요."
          : lowBalance
            ? "총자산이 19,900원 이하라 20,000원 무료충전이 가능해요" +
              (refillsRemaining == null ? "." : " · 오늘 " + refillsRemaining + "회 남음")
          : tableBalance > 0
            ? "총 자산 중 " + formatHoldemAsset(tableBalance) +
              "은 현재 테이블에서 사용 중이며, " +
              formatHoldemAsset(availableBalance) + "을 사용할 수 있습니다."
            : "";
    }
    var refillButton = $("create-holdem-wallet-refill-btn");
    if (refillButton) {
      refillButton.classList.toggle("hidden", !(lowBalance || holdemWalletRefillPending));
      refillButton.disabled = !canFreeRefill || holdemWalletRefillPending;
      refillButton.textContent = holdemWalletRefillPending
        ? "충전 중..."
        : refillLimitReached
          ? "오늘 무료충전 완료"
        : "20,000원 무료충전";
    }
    var recordButton = $("create-holdem-asset-record-btn");
    if (totalAssets != null && !holdemWalletPending) {
      recordHoldemAssetSnapshot(me.nick, totalAssets);
    }
    if (recordButton) recordButton.disabled = holdemWalletPending || totalAssets == null;

    var slider = $("create-holdem-buyin-slider");
    var availableMax = availableBalance == null
      ? HOLDEM_DEFAULT_BUY_IN
      : Math.min(HOLDEM_MAX_BUY_IN, availableBalance);
    var canBuyIn = availableBalance != null && availableMax >= HOLDEM_MIN_BUY_IN;
    var selectedOption = holdemBuyInOption(createHoldemBuyIn);
    var selectedBuyInAvailable = canBuyIn && !!selectedOption &&
      selectedOption.minBuyIn <= availableMax;
    if (slider) {
      slider.min = String(HOLDEM_MIN_BUY_IN);
      slider.max = String(HOLDEM_MAX_BUY_IN);
      slider.step = String(HOLDEM_CHIP_UNIT);
      slider.value = selectedBuyInAvailable ? String(createHoldemBuyIn) : "";
      slider.disabled = mode !== "ring" || !canBuyIn || holdemWalletPending;
    }
    if ($("create-holdem-buyin-output")) {
      $("create-holdem-buyin-output").textContent = canBuyIn
        ? holdemBuyInRangeLabel(createHoldemBuyIn)
        : "선택 불가";
    }
    if ($("create-holdem-buyin-note")) {
      $("create-holdem-buyin-note").textContent = canBuyIn
        ? "선택한 블라인드 테이블에 " + holdemBuyInRangeLabel(createHoldemBuyIn) +
          " 범위로 입장합니다 · " +
          holdemBlindLabel(createHoldemBuyIn)
        : "바이인에 필요한 홀덤 자산이 부족해요.";
    }
    if (mode === "ring" && $("create-holdem-rule-summary")) {
      $("create-holdem-rule-summary").textContent =
        canBuyIn && selectedBuyInAvailable
          ? holdemRingSummaryLabel(createHoldemBuyIn)
          : canBuyIn
            ? "참가비용을 선택하세요"
            : "참가비용 선택 불가";
    }
    var presetBox = $("create-holdem-buyin-presets");
    if (presetBox) {
      var presets = presetBox.querySelectorAll("[data-holdem-buyin]");
      for (var i = 0; i < presets.length; i++) {
        var amount = Number(presets[i].getAttribute("data-holdem-buyin")) || 0;
        var option = holdemBuyInOption(amount);
        presets[i].disabled = mode !== "ring" || !canBuyIn ||
          !option || option.minBuyIn > availableMax || holdemWalletPending;
        presets[i].classList.toggle("active", selectedBuyInAvailable && amount === createHoldemBuyIn);
      }
    }
    var confirm = $("create-holdem-mode-confirm");
    if (confirm) {
      confirm.disabled = mode === "ring" &&
        (!canBuyIn || !selectedBuyInAvailable || holdemWalletPending || holdemWalletRefillPending);
    }
  }
  function applyHoldemWalletProfile(wallet) {
    holdemWalletProfile = wallet && Number.isFinite(Number(wallet.balance))
      ? {
        balance: Math.max(0, Math.floor(Number(wallet.balance))),
        tableBalance: Math.max(0, Math.floor(Number(wallet.tableBalance) || 0)),
        totalAssets: Math.max(
          0,
          Math.floor(Number(wallet.totalAssets) || Number(wallet.balance))
        ),
        initialBalance: Math.max(0, Math.floor(Number(wallet.initialBalance) || HOLDEM_INITIAL_ASSETS)),
        refillsUsedToday: Math.max(0, Math.floor(Number(wallet.refillsUsedToday) || 0)),
        refillsRemainingToday: wallet.refillsRemainingToday != null &&
          Number.isFinite(Number(wallet.refillsRemainingToday))
          ? Math.max(0, Math.floor(Number(wallet.refillsRemainingToday)))
          : null,
        dailyRefillLimit: Math.max(0, Math.floor(Number(wallet.dailyRefillLimit) || 3))
      }
      : null;
    holdemWalletNick = holdemWalletProfile ? String(me.nick || "") : "";
    return holdemWalletProfile;
  }
  async function loadHoldemWallet(force) {
    var requestedNick = String(me.nick || "");
    if (!force && (
      holdemWalletPending ||
      (holdemWalletProfile && holdemWalletNick === requestedNick)
    )) {
      renderHoldemWalletControls(activeCreateHoldemMode);
      return holdemWalletProfile;
    }
    if (!window.Db || !Db.getHoldemWallet || !sessionAuthHash) {
      holdemWalletProfile = null;
      holdemWalletNick = "";
      renderHoldemWalletControls(activeCreateHoldemMode);
      return null;
    }
    var requestSeq = ++holdemWalletRequestSeq;
    if (holdemWalletNick !== requestedNick) {
      holdemWalletProfile = null;
      holdemWalletNick = "";
    }
    holdemWalletPending = true;
    renderHoldemWalletControls(activeCreateHoldemMode);
    var result;
    try {
      result = await Db.getHoldemWallet(roomLeaseAuth());
    } catch (error) {
      result = null;
    }
    if (requestSeq !== holdemWalletRequestSeq) {
      return null;
    }
    if (requestedNick !== String(me.nick || "")) {
      holdemWalletPending = false;
      holdemWalletProfile = null;
      holdemWalletNick = "";
      renderHoldemWalletControls(activeCreateHoldemMode);
      return null;
    }
    holdemWalletPending = false;
    var wallet = result && result.ok && result.wallet &&
      typeof result.wallet === "object"
      ? result.wallet
      : null;
    applyHoldemWalletProfile(wallet);
    holdemWalletNick = holdemWalletProfile ? requestedNick : "";
    renderHoldemWalletControls(activeCreateHoldemMode);
    return holdemWalletProfile;
  }
  async function refillCreateHoldemWallet() {
    if (holdemWalletRefillPending) return;
    if (!window.Db || !Db.refillHoldemWallet || !sessionAuthHash) {
      toast("무료충전을 처리할 수 없어 잠시 후 다시 시도해주세요");
      return;
    }
    if (!holdemWalletProfile) await loadHoldemWallet(true);
    var totalAssets = holdemWalletProfile && Number.isFinite(Number(holdemWalletProfile.totalAssets))
      ? Math.max(0, Math.floor(Number(holdemWalletProfile.totalAssets)))
      : null;
    if (totalAssets == null || totalAssets >= HOLDEM_FREE_REFILL_ASSET_LIMIT) {
      toast(totalAssets == null
        ? "자산을 확인한 뒤 다시 시도해주세요"
        : "총자산이 19,900원 이하일 때 무료충전할 수 있어요");
      return;
    }
    holdemWalletRefillPending = true;
    renderHoldemWalletControls(activeCreateHoldemMode);
    var result;
    try {
      result = await Db.refillHoldemWallet(roomLeaseAuth());
    } catch (error) {
      result = { ok: false, reason: "network" };
    }
    holdemWalletRefillPending = false;
    if (result && result.wallet) {
      applyHoldemWalletProfile(result.wallet);
    }
    renderHoldemWalletControls(activeCreateHoldemMode);
    if (result && result.ok) {
      toast("20,000원 무료충전 완료");
      return;
    }
    if (result && result.reason === "assets_remaining") {
      toast("총자산이 20,000원 이상이라 무료충전은 사용할 수 없어요");
    } else if (result && result.reason === "refill_limit") {
      toast("오늘 무료충전 3회를 모두 사용했어요");
    } else if (result && result.reason === "auth") {
      toast("로그인을 확인한 뒤 다시 시도해주세요");
    } else {
      toast("무료충전에 실패했어요. 잠시 후 다시 시도해주세요");
    }
    loadHoldemWallet(true);
  }
  function setCreateHoldemBuyIn(value) {
    var balance = holdemWalletProfile
      ? Math.max(0, Math.floor(Number(holdemWalletProfile.balance) || 0))
      : 0;
    var max = Math.min(HOLDEM_MAX_BUY_IN, balance);
    createHoldemBuyIn = holdemBuyInForBalance(max, value);
    renderHoldemWalletControls(activeCreateHoldemMode);
  }
  function renderCreateHoldemMode(mode, speed) {
    mode = "ring";
    activeCreateHoldemMode = mode;
    speed = "normal";
    var modeBox = $("create-holdem-mode");
    if (modeBox) {
      modeBox.hidden = true;
      modeBox.classList.add("hidden");
      modeBox.setAttribute("aria-hidden", "true");
      var modeCards = modeBox.querySelectorAll("[data-holdem-mode]");
      for (var i = 0; i < modeCards.length; i++) {
        var cardMode = modeCards[i].getAttribute("data-holdem-mode");
        var modeActive = cardMode === mode;
        modeCards[i].hidden = true;
        modeCards[i].classList.add("hidden");
        modeCards[i].disabled = cardMode !== "ring";
        modeCards[i].setAttribute("aria-disabled", cardMode === "ring" ? "false" : "true");
        modeCards[i].classList.toggle("active", modeActive);
        modeCards[i].setAttribute("aria-pressed", modeActive ? "true" : "false");
      }
    }
    var speedBox = $("create-holdem-speed");
    if (speedBox) {
      var speedButtons = speedBox.querySelectorAll("[data-holdem-speed]");
      for (var j = 0; j < speedButtons.length; j++) {
        var speedActive = speedButtons[j].getAttribute("data-holdem-speed") === speed;
        speedButtons[j].classList.toggle("active", speedActive);
        speedButtons[j].setAttribute("aria-pressed", speedActive ? "true" : "false");
      }
    }
    if ($("create-holdem-speed-group")) {
      $("create-holdem-speed-group").hidden = true;
      $("create-holdem-speed-group").classList.add("hidden");
      $("create-holdem-speed-group").setAttribute("aria-hidden", "true");
    }
    if ($("create-holdem-buyin-group")) {
      $("create-holdem-buyin-group").classList.remove("hidden");
    }
    if ($("create-holdem-rule-summary")) {
      $("create-holdem-rule-summary").textContent =
        selectedCreateHoldemBuyIn()
          ? holdemRingSummaryLabel(createHoldemBuyIn)
          : "참가비용을 선택하세요";
    }
    if ($("create-holdem-mode-confirm")) {
      $("create-holdem-mode-confirm").textContent = "홀덤 방 만들기";
    }
    renderHoldemWalletControls(mode);
    return mode;
  }
  function holdemCreateGameId(mode, speed) {
    return "holdem_ring";
  }
  function openMenu() {
    if ($("menu-main")) $("menu-main").classList.remove("hidden");
    if ($("menu-rules")) $("menu-rules").classList.add("hidden");
    if ($("menu-catch-rewards")) $("menu-catch-rewards").classList.add("hidden");
    if ($("menu-title")) $("menu-title").textContent = "메뉴";
    renderNickColorControls();
    openModal("menu-modal");
  }
  function requestBegin() {
    if (!(G.seats.black && G.seats.white)) { toast("흑·백 두 자리가 다 차야 시작해요"); return; }
    if (netMode && sendBeginRequest("omok")) return;
    if (netMode && !amHost) { Net.send({ t: "begin", by: me.nick, gseq: G.gameSeq }); return; }
    beginGame(me.nick);
  }
  var omokSolo = false;
  var omokAI = { on: false, level: null, color: WHITE };
  var aiPending = false;
  var AI_NICK = "AI";
  var AI_THINK_DELAY_MS = 1000;
  var AI_MOVE_DEADLINE_MARGIN_MS = 900;
  var PRO_DEPTH_30_SECONDS = 15;
  var PRO_DEPTH_60_SECONDS = 17;
  var PRO_DEPTH_120_SECONDS = 19;
  var PRO_UNLIMITED_DEPTH = 21;
  var aiThinkSeq = 0;
  var aiWorker = null;
  var aiWorkerKind = null;
  var aiMoveGuardId = null;
  var proHint = null;
  var proHintPending = false;
  var proHintToken = 0;
  var proHintWorker = null;
  var proHintContext = null;
  var proHintSeed = null;
  var proHintVariation = [];
  var proHintLineVisible = false;
  var PRO_HINT_PV_LIMIT = 5;

  function isGunaAdmin() {
    return me.isAdmin === true && me.nick === ADMIN;
  }
  function proHintPositionKey() {
    var moves = G.history || [];
    var parts = [String(G.gameSeq || 0), String(G.turn), String(moves.length)];
    for (var i = 0; i < moves.length; i++) {
      parts.push(moves[i].r + "," + moves[i].c + "," + moves[i].color);
    }
    return parts.join("|");
  }
  function proHintSessionActive() {
    if (!isGunaAdmin() || !omokAI.on || omokAI.level !== "god" || !G.started || G.over) return false;
    var humanSeat = G.seats.black === me.nick ? "black" : (G.seats.white === me.nick ? "white" : null);
    return !!humanSeat && G.seats[humanSeat === "black" ? "white" : "black"] === AI_NICK;
  }
  function canRequestProHint() {
    return proHintSessionActive() && !G.paused && G.turn !== omokAI.color &&
      G.seats[colorName(G.turn)] === me.nick;
  }
  function hasCurrentProHint() {
    return !!(proHint && proHintContext &&
      proHintContext.position === proHintPositionKey() &&
      proHintContext.color === G.turn &&
      G.board[proHint.r] && G.board[proHint.r][proHint.c] === 0);
  }
  function normalizeProHintAnalysis(board, analysis, color) {
    if (!analysis || !Array.isArray(analysis.pv) || !analysis.pv.length) return null;
    var position = board.map(function (row) { return row.slice(); });
    var pv = [], side = color;
    for (var i = 0; i < analysis.pv.length && pv.length < PRO_HINT_PV_LIMIT; i++) {
      var raw = analysis.pv[i];
      var r = Array.isArray(raw) ? Number(raw[0]) : Number(raw && raw.r);
      var c = Array.isArray(raw) ? Number(raw[1]) : Number(raw && raw.c);
      if (!Number.isInteger(r) || !Number.isInteger(c) ||
          r < 0 || r >= SIZE || c < 0 || c >= SIZE || position[r][c] !== 0) break;
      var result = Renju.checkMove(position, r, c, side);
      if (!result.legal) break;
      pv.push([r, c]);
      position[r][c] = side;
      if (result.win) break;
      side = side === BLACK ? WHITE : BLACK;
    }
    if (!pv.length) return null;
    return {
      depth: Number(analysis.depth) || 0,
      selectiveDepth: Number(analysis.selectiveDepth) || 0,
      evaluation: String(analysis.evaluation || ""),
      timeMs: Number(analysis.timeMs) || 0,
      pv: pv
    };
  }
  function hasCurrentProHintVariation() {
    return proHintLineVisible && hasCurrentProHint() && proHintVariation.length > 0;
  }
  function hideProHintExplanation() {
    proHintLineVisible = false;
    proHintVariation = [];
    var panel = $("pro-hint-analysis");
    if (panel) {
      panel.classList.remove("thinking");
      panel.classList.add("hidden");
    }
  }
  function ensureProHintExplanation() {
    if (!isGunaAdmin()) return null;
    var panel = $("pro-hint-analysis");
    if (panel) return panel;
    panel = document.createElement("section");
    panel.id = "pro-hint-analysis";
    panel.className = "pro-hint-analysis hidden";
    panel.setAttribute("aria-live", "polite");
    panel.innerHTML = '<div class="pro-hint-analysis-head"><div>'
      + '<p class="pro-hint-analysis-kicker">프로 예상 수순</p>'
      + '<strong id="pro-hint-analysis-meta"></strong></div>'
      + '<button class="pro-hint-analysis-close" type="button" aria-label="예상 수순 닫기" title="예상 수순 닫기">✕</button></div>'
      + '<p id="pro-hint-analysis-summary" class="pro-hint-analysis-summary"></p>'
      + '<ul id="pro-hint-analysis-reasons" class="pro-hint-analysis-reasons"></ul>'
      + '<p class="pro-hint-analysis-note">상대가 다른 수를 두면 이후 예상 수순도 달라집니다.</p>';
    panel.querySelector(".pro-hint-analysis-close").addEventListener("click", function () {
      if (proHintPending) clearProHint(true);
      else hideProHintExplanation();
      render();
    });
    var boardWrap = document.querySelector("#game .board-wrap");
    if (!boardWrap || !boardWrap.parentNode) return null;
    boardWrap.parentNode.insertBefore(panel, boardWrap.nextSibling);
    return panel;
  }
  function showProHintThinking() {
    var panel = ensureProHintExplanation();
    if (!panel) return;
    panel.classList.add("thinking");
    $("pro-hint-analysis-meta").textContent = "최선 수와 예상 수순 계산 중";
    $("pro-hint-analysis-summary").textContent = "현재 판을 깊게 읽고 있습니다.";
    $("pro-hint-analysis-reasons").innerHTML = "";
    panel.classList.remove("hidden");
  }
  function showProHintExplanation() {
    if (!isGunaAdmin() || !proHintSessionActive() || !hasCurrentProHint()) return;
    if (!window.ProHintExplain || !window.ProHintExplain.explainLine) {
      toast("프로 추천 해설을 불러오지 못했어요");
      return;
    }
    var analysis = proHintContext.analysis || { pv: [[proHint.r, proHint.c]] };
    var explanation = window.ProHintExplain.explainLine(
      G.board, analysis.pv, proHintContext.color, Renju
    );
    if (!explanation) {
      toast("현재 판에서는 추천 이유를 계산하지 못했어요");
      return;
    }
    var panel = ensureProHintExplanation();
    if (!panel) return;
    panel.classList.remove("thinking");
    proHintVariation = explanation.steps.slice(0, PRO_HINT_PV_LIMIT);
    proHintLineVisible = true;
    var meta = [(proHintContext.color === BLACK ? "흑" : "백") + " 차례"];
    meta.push(proHintVariation.length > 1 ? "최선 응수 기준" : "추천수 분석");
    if (analysis.depth) meta.push("깊이 " + analysis.depth);
    meta.push(proHintVariation.length + "수");
    $("pro-hint-analysis-meta").textContent = meta.join(" · ");
    $("pro-hint-analysis-summary").textContent = explanation.summary;
    var list = $("pro-hint-analysis-reasons");
    list.innerHTML = "";
    explanation.reasons.forEach(function (reason) {
      var item = document.createElement("li");
      item.textContent = reason;
      list.appendChild(item);
    });
    panel.classList.remove("hidden");
    render();
  }
  function toggleProHintExplanation() {
    if (hasCurrentProHintVariation()) {
      hideProHintExplanation();
      render();
      return;
    }
    showProHintExplanation();
  }
  function clearProHint(terminateWorker) {
    proHintToken++;
    if (terminateWorker && proHintWorker) {
      proHintWorker.terminate();
      if (aiWorker === proHintWorker) { aiWorker = null; aiWorkerKind = null; }
    }
    proHintWorker = null;
    proHintPending = false;
    proHint = null;
    proHintContext = null;
    proHintSeed = null;
    hideProHintExplanation();
  }
  function syncProHintState() {
    if (proHintSeed &&
        (proHintSeed.position !== proHintPositionKey() || proHintSeed.color !== G.turn ||
         !proHintSessionActive())) {
      proHintSeed = null;
    }
    if (proHintContext && (proHintContext.position !== proHintPositionKey() || !proHintSessionActive())) {
      clearProHint(true);
    }
  }
  function failProHint(token, worker) {
    if (token !== proHintToken) return;
    proHintToken++;
    worker.terminate();
    if (aiWorker === worker) { aiWorker = null; aiWorkerKind = null; }
    proHintWorker = null;
    proHintPending = false;
    proHint = null;
    proHintContext = null;
    hideProHintExplanation();
    toast("프로 추천수를 불러오지 못했어요", 2600);
  }
  function useProHintSeed() {
    if (!proHintSeed || proHintSeed.position !== proHintPositionKey() ||
        proHintSeed.color !== G.turn) return false;
    var analysis = normalizeProHintAnalysis(G.board, proHintSeed.analysis, G.turn);
    proHintSeed = null;
    if (!analysis) return false;
    proHint = { r: analysis.pv[0][0], c: analysis.pv[0][1] };
    proHintContext = {
      position: proHintPositionKey(),
      color: G.turn,
      analysis: analysis
    };
    preview = null;
    if ($("confirm-bar")) $("confirm-bar").classList.add("hidden");
    render();
    toast("프로라면 표시된 자리에 둡니다", 2800);
    return true;
  }
  function rememberProHintContinuation(aiMove, analysis) {
    proHintSeed = null;
    if (!Array.isArray(aiMove) || !analysis || !Array.isArray(analysis.pv) ||
        analysis.pv.length < 2 || !proHintSessionActive() || G.turn === omokAI.color) return;
    var first = analysis.pv[0];
    if (!Array.isArray(first) || first[0] !== aiMove[0] || first[1] !== aiMove[1]) return;
    var continuation = normalizeProHintAnalysis(G.board, {
      depth: analysis.depth,
      selectiveDepth: analysis.selectiveDepth,
      evaluation: analysis.evaluation,
      timeMs: analysis.timeMs,
      pv: analysis.pv.slice(1)
    }, G.turn);
    if (!continuation) return;
    proHintSeed = {
      position: proHintPositionKey(),
      color: G.turn,
      analysis: continuation
    };
  }
  function requestProHint() {
    if (!isGunaAdmin()) return;
    if (!proHintSessionActive()) return;
    if (!canRequestProHint()) { toast(G.paused ? "일시정지 중이에요" : "내 차례에만 추천수를 볼 수 있어요"); return; }
    if (proHintPending) { toast("프로 추천수 분석 중..."); return; }
    if (useProHintSeed()) return;

    clearProHint(true);
    preview = null;
    if ($("confirm-bar")) $("confirm-bar").classList.add("hidden");
    var worker = ensureAiWorker("god");
    if (!worker) { toast("프로 추천수를 불러오지 못했어요"); return; }

    var token = ++proHintToken;
    var requestId = "pro-hint-" + token;
    var board = G.board.map(function (row) { return row.slice(); });
    var history = (G.history || []).map(function (move) { return { r: move.r, c: move.c, color: move.color }; });
    var color = G.turn;
    proHintPending = true;
    proHintWorker = worker;
    proHintContext = { position: proHintPositionKey(), color: color };
    showProHintThinking();
    render();
    toast("프로 추천수 분석 중...");

    worker.onmessage = function (event) {
      if (token !== proHintToken) return;
      var data = event.data || {};
      if (data.type === "progress") {
        return;
      }
      if (data.id !== requestId) return;
      var move = data.move;
      var stillCurrent = proHintContext && proHintContext.position === proHintPositionKey() && canRequestProHint();
      var legal = Array.isArray(move) && move.length === 2 && stillCurrent &&
        Renju.checkMove(G.board, move[0], move[1], color).legal;
      if (data.error || !legal) { failProHint(token, worker); return; }
      worker.onmessage = null;
      worker.onerror = null;
      proHintWorker = null;
      proHintPending = false;
      proHint = { r: move[0], c: move[1] };
      var rawAnalysis = data.stats && data.stats.analysis;
      var analysis = normalizeProHintAnalysis(G.board, rawAnalysis, color);
      if (!analysis || analysis.pv[0][0] !== move[0] || analysis.pv[0][1] !== move[1]) {
        analysis = { depth: 0, selectiveDepth: 0, evaluation: "", timeMs: 0, pv: [[move[0], move[1]]] };
      }
      proHintContext.analysis = analysis;
      hideProHintExplanation();
      render();
      toast("프로라면 표시된 자리에 둡니다", 2800);
    };
    worker.onerror = function () { failProHint(token, worker); };
    worker.postMessage({
      type: "search",
      id: requestId,
      board: board,
      history: history,
      color: color,
      options: rapfiHintSearchOptions()
    });
  }
  function clearAiMoveGuard() {
    if (aiMoveGuardId != null) {
      clearTimeout(aiMoveGuardId);
      aiMoveGuardId = null;
    }
  }
  function cancelAiSearch() {
    aiThinkSeq++;
    aiPending = false;
    clearAiMoveGuard();
    clearProHint(false);
    hideProLoadProgress();
    if (aiWorker) {
      aiWorker.onmessage = null;
      aiWorker.onerror = null;
      aiWorker.terminate();
      aiWorker = null;
      aiWorkerKind = null;
    }
  }
  function ensureAiWorker(level) {
    var kind = level === "god" ? "rapfi" : "classic";
    if (aiWorker && aiWorkerKind === kind) return aiWorker;
    if (aiWorker) {
      aiWorker.terminate();
      aiWorker = null;
      aiWorkerKind = null;
    }
    if (!window.Worker) return null;
    try {
      aiWorker = new Worker(kind === "rapfi"
        ? "rapfi-worker.js?v=rapfi-3aedf3a-depth-v1-20260717"
        : "omok-ai-worker.js?v=ai-hard-liveness-v1-20260717");
      aiWorkerKind = kind;
    } catch (e) {
      aiWorker = null;
      aiWorkerKind = null;
    }
    return aiWorker;
  }
  function aiSearchOptions() {
    var remaining = G.moveDeadline ? Math.max(0, G.moveDeadline - Date.now()) : 0;
    var maxDepth = !G.timerSec ? 7 : (G.timerSec >= 120 ? 8 : (G.timerSec >= 60 ? 7 : 6));
    var options = { maxDepth: maxDepth };
    if (G.timerSec && remaining) options.softTimeMs = Math.max(500, remaining - 1200);
    return options;
  }
  function emergencyAiMove(board, color) {
    var opponent = color === BLACK ? WHITE : BLACK;
    var legalMoves = [];
    var bestMove = null;
    var bestScore = -Infinity;
    for (var r = 0; r < SIZE; r++) {
      for (var c = 0; c < SIZE; c++) {
        if (board[r][c] !== 0) continue;
        var result = Renju.checkMove(board, r, c, color);
        if (!result.legal) continue;
        if (result.win) return [r, c];
        legalMoves.push([r, c]);
      }
    }
    for (var i = 0; i < legalMoves.length; i++) {
      var move = legalMoves[i];
      var threat = Renju.checkMove(board, move[0], move[1], opponent);
      if (threat.legal && threat.win) return move;
    }
    for (var j = 0; j < legalMoves.length; j++) {
      var candidate = legalMoves[j];
      var neighbors = 0;
      for (var dr = -2; dr <= 2; dr++) {
        for (var dc = -2; dc <= 2; dc++) {
          if (!dr && !dc) continue;
          var nr = candidate[0] + dr, nc = candidate[1] + dc;
          if (nr >= 0 && nr < SIZE && nc >= 0 && nc < SIZE && board[nr][nc] !== 0) {
            neighbors += (Math.abs(dr) <= 1 && Math.abs(dc) <= 1) ? 3 : 1;
          }
        }
      }
      var centerDistance = Math.abs(candidate[0] - 7) + Math.abs(candidate[1] - 7);
      var score = neighbors * 100 - centerDistance;
      if (score > bestScore) {
        bestScore = score;
        bestMove = candidate;
      }
    }
    return bestMove;
  }
  function fallbackAiMove(board, color) {
    var move = null;
    try {
      if (window.OmokAI && window.OmokAI.bestMoveLegacy) {
        var copy = board.map(function (row) { return row.slice(); });
        move = window.OmokAI.bestMoveLegacy(copy, color, "hard");
      }
    } catch (e) {}
    if (Array.isArray(move) && move.length === 2 &&
        Renju.checkMove(board, move[0], move[1], color).legal) {
      return move;
    }
    return emergencyAiMove(board, color);
  }
  function proSearchDepth() {
    if (!G.timerSec) return PRO_UNLIMITED_DEPTH;
    if (G.timerSec >= 120) return PRO_DEPTH_120_SECONDS;
    if (G.timerSec >= 60) return PRO_DEPTH_60_SECONDS;
    return PRO_DEPTH_30_SECONDS;
  }
  function rapfiSearchOptions() {
    return {
      timerSec: G.timerSec || 0,
      deadlineMs: G.moveDeadline || 0,
      maxDepth: proSearchDepth(),
      depthTarget: true
    };
  }
  function rapfiHintSearchOptions() {
    if (!G.timerSec || !G.moveDeadline) return rapfiSearchOptions();
    var now = Date.now();
    var remaining = Math.max(0, G.moveDeadline - now);
    var desired = Math.min(8000, Math.max(1200, G.timerSec * 80));
    var reserve = Math.max(5000, Math.min(15000, G.timerSec * 1000 * 0.2));
    var budget = Math.max(250, Math.min(desired, remaining - reserve));
    return {
      timerSec: G.timerSec,
      deadlineMs: now + budget + 1200,
      maxDepth: 12
    };
  }
  function afterBoardPaint(fn) {
    if (window.requestAnimationFrame && (typeof document === "undefined" || !document.hidden)) {
      window.requestAnimationFrame(function () { setTimeout(fn, 0); });
    } else {
      setTimeout(fn, 16);
    }
  }
  function normalizeAiLevel(level) {
    return ["easy", "medium", "hard", "master", "god"].indexOf(level) >= 0 ? level : null;
  }
  function aiLevelName(lv) {
    return lv === "easy" ? "초보" : lv === "medium" ? "중수" : lv === "hard" ? "고수" :
      lv === "master" ? "초고수" : lv === "god" ? "프로" : "AI";
  }
  function seatDisplay(nick) { return nick === AI_NICK ? aiLevelName(G.aiLevel) : nick; }
  function aiHumanSeatColor(seats, nick) {
    if (!seats) return null;
    if (seats.black === nick) return "black";
    if (seats.white === nick) return "white";
    return null;
  }
  function startOmokSolo() {
    if (netMode && roster.length > 1) { toast("혼자 연습은 방에 나 혼자 있을 때만 돼요"); return; }
    cancelAiSearch();
    omokSolo = true; omokAI.on = false;
    G.seats = { black: me.nick, white: me.nick };
    beginGame(me.nick);
    renderPresenceUI();
    toast("혼자 연습 — 흑·백 번갈아 둬보세요");
  }
  function beginAiGameNow(level, humanColor, aiSeat) {
    omokSolo = false; omokAI.on = true; omokAI.level = level; aiPending = false;
    G.aiLevel = normalizeAiLevel(level);
    omokAI.color = (aiSeat === "black") ? BLACK : WHITE;
    G.seats[aiSeat] = AI_NICK;
    beginGame(me.nick);
    renderPresenceUI();
    broadcastRoomOpen();
    aiTick();
    var nm = aiLevelName(level);
    toast(nm + "와 대국 — 당신은 " + (humanColor === "white" ? "백(후공)" : "흑(선공)"));
    if (level === "god") {
      var timerLabel = !G.timerSec ? "무한" : G.timerSec === 60 ? "1분" : G.timerSec === 120 ? "2분" : G.timerSec + "초";
      addChatTo("omok", "__sys", "프로는 설정 시간이 길수록 목표 분석 깊이가 올라갑니다. 30초는 깊이 15, 1분은 17, 2분은 19, 무한은 21이며 목표 깊이를 완주하면 바로 둡니다. 현재 설정: " + timerLabel);
    }
  }
  function startAiGame(level) {
    if (!window.OmokAI) { toast("AI를 불러오지 못했어요"); return; }
    var humanColor = aiHumanSeatColor(G.seats, me.nick);
    if (!humanColor) { toast("먼저 흑이나 백 자리에 앉아주세요"); return; }
    var aiSeat = (humanColor === "white") ? "black" : "white";
    if (G.seats[aiSeat] && G.seats[aiSeat] !== AI_NICK) { toast("반대 자리가 비어 있어야 AI와 둘 수 있어요"); return; }
    cancelAiSearch();
    if (level !== "god") {
      beginAiGameNow(level, humanColor, aiSeat);
      return;
    }

    var prepToken = aiThinkSeq;
    var worker = ensureAiWorker(level);
    if (!worker) {
      beginAiGameNow("master", humanColor, aiSeat);
      toast("프로 AI를 불러오지 못해 초고수로 시작해요");
      return;
    }
    var settled = false;
    function seatsStillReady() {
      return aiHumanSeatColor(G.seats, me.nick) === humanColor &&
        (!G.seats[aiSeat] || G.seats[aiSeat] === AI_NICK);
    }
    function startFallback() {
      if (settled || prepToken !== aiThinkSeq) return;
      settled = true;
      hideProLoadProgress();
      worker.terminate();
      if (aiWorker === worker) { aiWorker = null; aiWorkerKind = null; }
      if (!seatsStillReady()) return;
      beginAiGameNow("master", humanColor, aiSeat);
      toast("프로 AI를 불러오지 못해 초고수로 시작해요");
    }
    worker.onmessage = function (event) {
      var data = event.data || {};
      if (data.type === "progress") {
        showProLoadProgress(data.percent, data.phase);
        return;
      }
      if (data.type === "error") { startFallback(); return; }
      if (data.type !== "ready" || settled || prepToken !== aiThinkSeq) return;
      settled = true;
      if (!seatsStillReady()) { cancelAiSearch(); return; }
      finishProLoadProgress();
      beginAiGameNow(level, humanColor, aiSeat);
    };
    worker.onerror = startFallback;
    showProLoadProgress(0, "download");
    worker.postMessage({ type: "init" });
  }
  function aiTick() {
    if (!omokAI.on || G.over || !G.started || aiPending) return;
    if (G.turn !== omokAI.color) return;
    aiPending = true;
    var token = ++aiThinkSeq, startedAt = Date.now(), gameSeq = G.gameSeq;
    var hlen = G.history ? G.history.length : 0;
    afterBoardPaint(function () {
      if (token !== aiThinkSeq || !omokAI.on || G.over || !G.started || G.turn !== omokAI.color) { aiPending = false; return; }
      var finished = false;
      function finish(mv, analysis) {
        if (finished) return;
        finished = true;
        clearAiMoveGuard();
        var wait = Math.max(0, AI_THINK_DELAY_MS - (Date.now() - startedAt));
        if (wait > 0) setTimeout(function () { applyAiMove(mv, analysis); }, wait);
        else applyAiMove(mv, analysis);
      }
      function applyAiMove(mv, analysis) {
        aiPending = false;
        if (token !== aiThinkSeq || !omokAI.on || G.over || !G.started) return;
        if (G.turn !== omokAI.color || G.gameSeq !== gameSeq || (G.history ? G.history.length : 0) !== hlen) {
          aiTick();
          return;
        }
        if (mv) {
          hostApplyMove(AI_NICK, mv[0], mv[1]);
          if (analysis) rememberProHintContinuation(mv, analysis);
        }
      }
      function finishWithFallback() {
        finish(fallbackAiMove(G.board, omokAI.color), null);
      }
      function isLegalMove(mv) {
        return Array.isArray(mv) && mv.length === 2 &&
          Renju.checkMove(G.board, mv[0], mv[1], omokAI.color).legal;
      }
      var worker = ensureAiWorker(omokAI.level);
      if (!worker) { finishWithFallback(); return; }
      function handleWorkerFailure() {
        if (finished || token !== aiThinkSeq) return;
        worker.terminate();
        if (aiWorker === worker) { aiWorker = null; aiWorkerKind = null; }
        if (omokAI.level === "god") {
          omokAI.level = "master";
          G.aiLevel = "master";
          toast("프로 AI 오류로 초고수로 전환했어요");
          G.rev++;
          broadcastState();
          updateTurnUI();
          renderPresenceUI();
          broadcastRoomOpen();
        }
        finishWithFallback();
      }
      worker.onmessage = function (event) {
        var data = event.data || {};
        if (data.id !== token || token !== aiThinkSeq) return;
        if (data.error || !isLegalMove(data.move)) {
          handleWorkerFailure();
          return;
        }
        finish(data.move, data.stats && data.stats.analysis);
      };
      worker.onerror = handleWorkerFailure;
      if (omokAI.level !== "god" && G.timerSec && G.moveDeadline) {
        var guardDelay = Math.max(0, G.moveDeadline - Date.now() - AI_MOVE_DEADLINE_MARGIN_MS);
        clearAiMoveGuard();
        aiMoveGuardId = setTimeout(function () {
          aiMoveGuardId = null;
          if (finished || token !== aiThinkSeq || !omokAI.on || G.over || !G.started ||
              G.turn !== omokAI.color || G.gameSeq !== gameSeq ||
              (G.history ? G.history.length : 0) !== hlen) return;
          worker.terminate();
          if (aiWorker === worker) { aiWorker = null; aiWorkerKind = null; }
          finishWithFallback();
        }, guardDelay);
      }
      if (omokAI.level === "god") {
        worker.postMessage({
          type: "search",
          id: token,
          board: G.board,
          history: G.history || [],
          color: omokAI.color,
          options: rapfiSearchOptions()
        });
      } else {
        worker.postMessage({
          id: token,
          board: G.board,
          color: omokAI.color,
          level: omokAI.level,
          options: aiSearchOptions()
        });
      }
    });
  }
  function onCenterBtn() {
    var b = $("center-btn");
    if (b && b.dataset.act === "solo") startOmokSolo(); else requestBegin();
  }
  function onSeatChipTap(color) {
    if (G.seats[color] === AI_NICK && isGunaAdmin() && proHintSessionActive()) {
      if (hasCurrentProHint()) toggleProHintExplanation();
      else requestProHint();
      return;
    }
    if (!netMode) return;
    var occ = G.seats[color];
    if (occ === me.nick) {
      if (G.started && !G.over) $("leave-modal").classList.remove("hidden");
      else requestSeat(me.nick, "spec");
    } else if (!occ) {
      requestSeat(me.nick, color);
    } else if (occ === AI_NICK && (!G.started || G.over)) {
      requestSeat(me.nick, color);
    }
  }

  function bind() {
    window.addEventListener("dongne-realtime-heartbeat", onRealtimeHeartbeat);
    $("enter-btn").addEventListener("click", enter);
    $("pw").addEventListener("keydown", function (e) { if (e.key === "Enter") enter(); });
    $("nick").addEventListener("keydown", function (e) { if (e.key === "Enter") $("pw").focus(); });

    canvas = $("board");
    var tStart = null, lastTouch = 0;
    canvas.addEventListener("touchstart", function (e) {
      var t = e.touches[0];
      tStart = { x: t.clientX, y: t.clientY, time: Date.now() };
    }, { passive: true });
    canvas.addEventListener("touchend", function (e) {
      lastTouch = Date.now();
      if (!tStart) return;
      var t = e.changedTouches[0];
      var dx = t.clientX - tStart.x, dy = t.clientY - tStart.y;
      var moved = Math.sqrt(dx * dx + dy * dy);
      var dt = Date.now() - tStart.time;
      tStart = null;
      if (moved < 12 && dt < 600) onBoardTap({ clientX: t.clientX, clientY: t.clientY });
    }, { passive: true });
    canvas.addEventListener("click", function (e) {
      if (Date.now() - lastTouch < 700) return;
      onBoardTap(e);
    });

    $("online-head").addEventListener("click", function () { renderPlayersList(); openModal("players-modal"); });
    $("alk-online-head").addEventListener("click", function () { renderPlayersList(); openModal("players-modal"); });
    $("menu-btn").addEventListener("click", openMenu);
    $("menu-rules-btn").addEventListener("click", function () { $("menu-main").classList.add("hidden"); $("menu-rules").classList.remove("hidden"); if ($("menu-title")) $("menu-title").textContent = "규칙"; });
    $("menu-rules-back").addEventListener("click", function () { $("menu-rules").classList.add("hidden"); $("menu-main").classList.remove("hidden"); if ($("menu-title")) $("menu-title").textContent = "메뉴"; });
    $("menu-nick-color-input").addEventListener("input", function () { setMyNickColor(this.value); });
    $("menu-nick-color-reset").addEventListener("click", function () { setMyNickColor(""); });
    $("menu-catch-rewards-btn").addEventListener("click", openCatchPersonalRewards);
    $("menu-catch-rewards-back").addEventListener("click", function () {
      $("menu-catch-rewards").classList.add("hidden");
      $("menu-main").classList.remove("hidden");
      if ($("menu-title")) $("menu-title").textContent = "메뉴";
    });
    $("catch-frame-picker-open").addEventListener("click", openCatchBoardFramePicker);
    $("catch-frame-picker-grid").addEventListener("click", function (event) {
      var card = event.target.closest("[data-catch-frame-id]");
      if (!card || !this.contains(card) || card.disabled) return;
      selectCatchBoardFrame(card.getAttribute("data-catch-frame-id"));
    });
    var rbtns = document.querySelectorAll("#menu-rules [data-rules]");
    for (var rb = 0; rb < rbtns.length; rb++) rbtns[rb].addEventListener("click", function () { $("menu-modal").classList.add("hidden"); showRules(this.getAttribute("data-rules")); });
    $("rank-btn").addEventListener("click", function () { openRank("omok"); });
    $("rank-info-btn").addEventListener("click", function () { renderRankInfo(); openModal("rank-info-modal"); });
    $("alk-rank-btn").addEventListener("click", function () { openRank(curRoomGame === "alk_terr" ? "alk_terr" : "alk"); });
    $("alk-map-gallery-btn").addEventListener("click", openAlkMapGallery);
    $("alk-map-random-btn").addEventListener("click", requestAlkRandomMode);
    $("alk-map-dialog-action").addEventListener("click", confirmAlkMapStart);
    var rtabs = document.querySelectorAll("#rank-tabs .rtab");
    for (var rt = 0; rt < rtabs.length; rt++) rtabs[rt].addEventListener("click", function () { rankTab = this.getAttribute("data-g"); renderSeason(); });
    $("confirm-place").addEventListener("click", confirmPlace);
    $("center-btn").addEventListener("click", onCenterBtn);
    var swapBtn = $("swap-btn");
    if (swapBtn) swapBtn.addEventListener("click", function () { requestSeatSwap("omok"); });
    $("ai-btn").addEventListener("click", function () { $("center-btn").classList.add("hidden"); $("ai-btn").classList.add("hidden"); $("ai-levels").classList.remove("hidden"); });
    $("ai-cancel").addEventListener("click", function () { cancelAiSearch(); $("ai-levels").classList.add("hidden"); updateCenterButton(); });
    var lvb = document.querySelectorAll(".lvbtn[data-ai]");
    for (var li = 0; li < lvb.length; li++) lvb[li].addEventListener("click", function () { startAiGame(this.getAttribute("data-ai")); });
    $("omok-again").addEventListener("click", function () { if (omokSolo) startOmokSolo(); else if (omokAI.on) startAiGame(omokAI.level); else requestBegin(); });
    $("omok-instant-replay").addEventListener("click", startInstantReplay);
    $("omok-win-rank").addEventListener("click", function () { openRank("omok"); });
    $("timer-box").addEventListener("click", function () {
      if (canSetTimer()) openTimerSettings("omok");
      else toast("방장이나 관리자만 시간을 바꿀 수 있어요");
    });
    $("alk-timer-box").addEventListener("click", function () {
      if (canSetTimer()) openTimerSettings("alk");
      else toast("방장이나 관리자만 시간을 바꿀 수 있어요");
    });
    $("chip-black").addEventListener("click", function () { onSeatChipTap("black"); });
    $("chip-white").addEventListener("click", function () { onSeatChipTap("white"); });
    $("leave-yes").addEventListener("click", function () { $("leave-modal").classList.add("hidden"); requestSeat(me.nick, "spec"); });
    $("leave-no").addEventListener("click", function () { $("leave-modal").classList.add("hidden"); });
    $("leave-void").addEventListener("click", sendVoidRequest);
    $("void-accept").addEventListener("click", function () {
      $("void-modal").classList.add("hidden");
      if (netMode) { if (voidReqFrom) Net.send({ t: "void_res", accept: true, from: voidReqFrom, gseq: voidReqGseq }); }
      else hostVoidGame(voidReqFrom);
      voidReqFrom = null;
    });
    $("void-decline").addEventListener("click", function () {
      $("void-modal").classList.add("hidden");
      if (netMode && voidReqFrom) Net.send({ t: "void_res", accept: false, from: voidReqFrom });
      voidReqFrom = null;
    });
    $("undo-btn").addEventListener("click", sendUndoRequest);
    $("resign-btn").addEventListener("click", function () { openModal("resign-modal"); });
    $("draw-btn").addEventListener("click", sendDrawRequest);
    $("draw-ask-yes").addEventListener("click", function () { respondDrawAskAuto(true); });
    $("draw-ask-no").addEventListener("click", function () { respondDrawAskAuto(false); });
    $("draw-accept").addEventListener("click", function () {
      $("draw-modal").classList.add("hidden");
      if (netMode) Net.send({ t: "draw_res", accept: true, from: drawReqFrom, gseq: drawReqGseq });
      else hostDrawGame();
      drawReqFrom = null;
    });
    $("draw-decline").addEventListener("click", function () {
      $("draw-modal").classList.add("hidden");
      if (netMode && drawReqFrom) Net.send({ t: "draw_res", accept: false, from: drawReqFrom });
      drawReqFrom = null;
    });
    $("begin-accept").addEventListener("click", function () { respondBeginRequest(true); });
    $("begin-decline").addEventListener("click", function () { respondBeginRequest(false); });
    var swapAccept = $("swap-accept"), swapDecline = $("swap-decline");
    if (swapAccept) swapAccept.addEventListener("click", function () { respondSwapRequest(true); });
    if (swapDecline) swapDecline.addEventListener("click", function () { respondSwapRequest(false); });
    $("resign-yes").addEventListener("click", function () { $("resign-modal").classList.add("hidden"); requestResign(); });
    $("resign-no").addEventListener("click", function () { $("resign-modal").classList.add("hidden"); });
    $("undo-accept").addEventListener("click", function () {
      $("undo-modal").classList.add("hidden");
      if (netMode) Net.send({ t: "undo_res", accept: true, from: me.nick, gseq: undoReqCtx ? undoReqCtx.gseq : G.gameSeq, hlen: undoReqCtx ? undoReqCtx.hlen : G.history.length });
      else performUndo();
    });
    $("undo-decline").addEventListener("click", function () {
      $("undo-modal").classList.add("hidden");
      if (netMode) Net.send({ t: "undo_res", accept: false, from: me.nick });
    });
    $("admin-btn").addEventListener("click", function () { $("menu-modal").classList.add("hidden"); openAdmin(); });
    $("presence-monitor-btn").addEventListener("click", function () {
      $("menu-modal").classList.add("hidden");
      openPresenceMonitor();
    });
    $("presence-monitor-reconnect").addEventListener("click", reconnectLobbyPresence);
    $("activity-log-btn").addEventListener("click", function () { $("menu-modal").classList.add("hidden"); openActivityLog(); });
    $("logout-btn").addEventListener("click", logoutAndReload);
    var activityFilterButtons = document.querySelectorAll("#activity-log-filters [data-activity-filter]");
    for (var af = 0; af < activityFilterButtons.length; af++) {
      activityFilterButtons[af].addEventListener("click", function () {
        setActivityFilter(this.getAttribute("data-activity-filter"));
      });
    }

    var closers = document.querySelectorAll("[data-close]");
    for (var i = 0; i < closers.length; i++) closers[i].addEventListener("click", function (e) { var m = e.target.closest(".modal-overlay"); if (m) { if (m.id === "begin-modal") beginReqCtx = null; if (m.id === "swap-modal") swapReqCtx = null; m.classList.add("hidden"); } });
    var overlays = document.querySelectorAll(".modal-overlay");
    for (var j = 0; j < overlays.length; j++) overlays[j].addEventListener("click", function (e) { if (e.target === this) { if (this.id === "begin-modal") beginReqCtx = null; if (this.id === "swap-modal") swapReqCtx = null; this.classList.add("hidden"); } });

    var chips = document.querySelectorAll("#timer-options .radio-chip, #alk-timer-options .radio-chip");
    for (var k = 0; k < chips.length; k++) chips[k].addEventListener("click", function () {
      requestSetTimer(parseInt(this.getAttribute("data-sec"), 10), this.closest("#alk-timer-options") ? "alk" : "omok");
    });
    $("pause-toggle").addEventListener("click", requestTogglePause);

    $("chat-input").addEventListener("keydown", function (e) { if (e.key === "Enter" && !e.isComposing) sendChat("omok"); });
    $("alk-chat-input").addEventListener("keydown", function (e) { if (e.key === "Enter" && !e.isComposing) sendChat("alk"); });
    $("holdem-chat-input").addEventListener("focus", function () { setHoldemChatFocusState(true); });
    $("holdem-chat-input").addEventListener("blur", function () {
      setHoldemChatFocusState(false);
    });
    $("chat-log").addEventListener("scroll", function () { if (this.scrollTop < 40) loadOlderChat(); });
    $("alk-menu-btn").addEventListener("click", openMenu);
    $("leave-room-btn").addEventListener("click", requestLeaveRoom);
    $("alk-leave-room-btn").addEventListener("click", requestLeaveRoom);
    $("leaveroom-yes").addEventListener("click", function () {
      $("leaveroom-modal").classList.add("hidden");
      var ctrl = activeController();
      if (ctrl && ctrl.requestLeaveAfterHand && ctrl.isBusy && ctrl.isBusy()) {
        ctrl.requestLeaveAfterHand();
        return;
      }
      leaveRoomToLobby();
    });
    $("leaveroom-no").addEventListener("click", function () { $("leaveroom-modal").classList.add("hidden"); });
    $("instant-replay-first").addEventListener("click", function () { setInstantReplayIndex(0); });
    $("instant-replay-prev").addEventListener("click", function () { if (instantReplay) setInstantReplayIndex(instantReplay.index - 1); });
    $("instant-replay-next").addEventListener("click", function () { if (instantReplay) setInstantReplayIndex(instantReplay.index + 1); });
    $("instant-replay-last").addEventListener("click", function () { if (instantReplay) setInstantReplayIndex(instantReplay.moves.length); });
    $("instant-replay-close").addEventListener("click", closeInstantReplay);
    $("replay-first").addEventListener("click", function () { replayIdx = 0; renderReplay(); });
    $("replay-prev").addEventListener("click", function () { if (replayIdx > 0) { replayIdx--; renderReplay(); } });
    $("replay-next").addEventListener("click", function () { if (replayIdx < replayMoves.length) { replayIdx++; renderReplay(); } });
    $("replay-last").addEventListener("click", function () { replayIdx = replayMoves.length; renderReplay(); });
    $("replay-close").addEventListener("click", function () { $("replay-modal").classList.add("hidden"); });

    // 로비
    $("lobby-menu-btn").addEventListener("click", openMenu);
    $("lobby-feedback-btn").addEventListener("click", openFeedbackModal);
    $("lobby-copy-link").addEventListener("click", copyCurrentLinkForChrome);
    $("feedback-send-btn").addEventListener("click", submitFeedbackForm);
    $("lobby-catch-gallery-btn").addEventListener("click", function () {
      if (window.CatchMind && CatchMind.openGallery) CatchMind.openGallery(controllerApi());
      else toast("갤러리를 열 수 없어요");
    });
    $("lobby-relay-gallery-btn").addEventListener("click", function () {
      if (window.RelayDrawing && RelayDrawing.openGallery) RelayDrawing.openGallery(controllerApi());
      else toast("앨범 갤러리를 열 수 없어요");
    });
    $("lobby-rank-btn").addEventListener("click", function () { openRank("all"); });
    $("lobby-online-btn").addEventListener("click", function () { openModal("lobby-online-modal"); });
    $("lobby-expand").addEventListener("click", function () {
      this.setAttribute("aria-expanded", String(this.getAttribute("aria-expanded") !== "true"));
      renderRoomList();
    });
    $("room-list").addEventListener("click", function (event) {
      var button = event.target.closest(".dn-room");
      var room = button && rooms[button.dataset.id];
      if (room) enterRoom(room.id, room.game, room.name);
    });
    bindDailyBoards();
    if (window.FoodHunt && $("foodgame")) FoodHunt.prepare($("foodgame"), localAssetUrl);
    var createGame = null;
    var createAlkMode = renderCreateAlkMode("alk");
    restoreHoldemCreateSelection();
    var createHoldemSpeed = "normal";
    var createHoldemMode = renderCreateHoldemMode("ring", createHoldemSpeed);
    $("lobby").addEventListener("click", function (event) {
      var button = event.target.closest("button[data-game]");
      if (!button || button.hidden || this.classList.contains("hidden")) return;
      var id = button.dataset.game;
      if (!canSeeGame(id) || !canSelectGame(id)) return;
      var def = gameDef(id);
      if (def && def.solo) return startSoloGame(id);
      createGame = id;
      $("create-heading").innerHTML = lobbyToy(id) + esc(gameName(id)) + " 방 만들기";
      $("create-name").value = "";
      $("create-name").placeholder = me.nick + "님의 방";
      $("create-confirm").textContent = id === "holdem" || (id === "alk" && ENABLE_ALK_TERRITORY) ? "다음" : "방 만들기";
      showCreateRoomStep("game");
      openModal("create-modal");
    });
    $("create-confirm").addEventListener("click", function () {
      if (!createGame || !canCreateGame(createGame)) return;
      var nm = $("create-name").value;
      if (createGame === "alk" && ENABLE_ALK_TERRITORY) {
        if ($("create-room-summary-name")) $("create-room-summary-name").textContent = nm.trim() || (me.nick + "님의 방");
        createAlkMode = renderCreateAlkMode(createAlkMode);
        showCreateRoomStep("alk-mode");
        return;
      }
      if (createGame === "holdem") {
        restoreHoldemCreateSelection();
        createHoldemSpeed = "normal";
        createHoldemMode = "ring";
        createHoldemMode = renderCreateHoldemMode(createHoldemMode, createHoldemSpeed);
        showCreateRoomStep("holdem-mode");
        loadHoldemWallet(true);
        return;
      }
      $("create-modal").classList.add("hidden");
      $("create-name").value = "";
      createRoom(createGame === "alk" ? "alk" : createGame, nm);
    });
    $("create-step-back").addEventListener("click", function () { showCreateRoomStep("game"); });
    $("create-alk-mode").addEventListener("click", function (event) {
      var card = event.target.closest(".create-mode-card");
      if (!card || !this.contains(card)) return;
      createAlkMode = renderCreateAlkMode(card.getAttribute("data-game"));
    });
    $("create-mode-confirm").addEventListener("click", function () {
      $("create-modal").classList.add("hidden");
      var nm = $("create-name").value; $("create-name").value = "";
      createRoom(createAlkMode, nm);
      showCreateRoomStep("game");
    });
    $("create-holdem-step-back").addEventListener("click", function () { showCreateRoomStep("game"); });
    $("create-holdem-asset-record-btn").addEventListener("click", function () {
      var totalAssets = holdemWalletProfile && Number.isFinite(Number(holdemWalletProfile.totalAssets))
        ? Math.max(0, Math.floor(Number(holdemWalletProfile.totalAssets)))
        : null;
      openHoldemAssetRecordDialog(me.nick, totalAssets);
    });
    $("create-holdem-wallet-refill-btn").addEventListener("click", refillCreateHoldemWallet);
    $("holdem-asset-record-close").addEventListener("click", closeHoldemAssetRecordDialog);
    $("holdem-asset-record-backdrop").addEventListener("click", function (event) {
      if (event.target === this) closeHoldemAssetRecordDialog();
    });
    $("holdem-asset-ranking-close").addEventListener("click", closeHoldemAssetRanking);
    $("holdem-asset-ranking-backdrop").addEventListener("click", function (event) {
      if (event.target === this) closeHoldemAssetRanking();
    });
    $("holdem-asset-ranking-list").addEventListener("click", function (event) {
      var row = event.target.closest("[data-holdem-rank-nick]");
      if (!row || !this.contains(row)) return;
      loadHoldemAssetRankingDetail(row.getAttribute("data-holdem-rank-nick"));
    });
    $("holdem-asset-ranking-detail").addEventListener("click", function (event) {
      if (event.target.closest("[data-holdem-ranking-back]")) backToHoldemAssetRankingList();
    });
    $("create-holdem-mode").addEventListener("click", function (event) {
      var card = event.target.closest("[data-holdem-mode]");
      if (!card || !this.contains(card)) return;
      createHoldemMode = renderCreateHoldemMode(card.getAttribute("data-holdem-mode"), createHoldemSpeed);
      storeHoldemCreateSelection(createHoldemMode, createHoldemSpeed, createHoldemBuyIn);
    });
    $("create-holdem-speed").addEventListener("click", function (event) {
      var option = event.target.closest("[data-holdem-speed]");
      if (!option || !this.contains(option)) return;
      createHoldemSpeed = option.getAttribute("data-holdem-speed") === "turbo" ? "turbo" : "normal";
      createHoldemMode = renderCreateHoldemMode(createHoldemMode, createHoldemSpeed);
      storeHoldemCreateSelection(createHoldemMode, createHoldemSpeed, createHoldemBuyIn);
    });
    $("create-holdem-buyin-slider").addEventListener("input", function () {
      setCreateHoldemBuyIn(this.value);
      createHoldemMode = renderCreateHoldemMode(createHoldemMode, createHoldemSpeed);
      storeHoldemCreateSelection(createHoldemMode, createHoldemSpeed, createHoldemBuyIn);
    });
    $("create-holdem-buyin-presets").addEventListener("click", function (event) {
      var option = event.target.closest("[data-holdem-buyin]");
      if (!option || !this.contains(option) || option.disabled) return;
      setCreateHoldemBuyIn(option.getAttribute("data-holdem-buyin"));
      createHoldemMode = renderCreateHoldemMode(createHoldemMode, createHoldemSpeed);
      storeHoldemCreateSelection(createHoldemMode, createHoldemSpeed, createHoldemBuyIn);
    });
    $("create-holdem-mode-confirm").addEventListener("click", function () {
      var selectedBuyIn = selectedCreateHoldemBuyIn();
      var selectedOption = holdemBuyInOption(selectedBuyIn);
      if (!selectedOption) {
        toast("참가비용을 먼저 선택하세요");
        renderHoldemWalletControls(createHoldemMode);
        return;
      }
      if (createHoldemMode === "ring" &&
          (!holdemWalletProfile ||
            Number(holdemWalletProfile.balance) < selectedOption.minBuyIn)) {
        toast("선택한 바이인에 필요한 홀덤 자산이 부족해요");
        loadHoldemWallet(true);
        return;
      }
      $("create-modal").classList.add("hidden");
      var nm = $("create-name").value; $("create-name").value = "";
      storeHoldemCreateSelection(createHoldemMode, createHoldemSpeed, createHoldemBuyIn);
      createRoom(
        holdemCreateGameId(createHoldemMode, createHoldemSpeed),
        nm,
        { buyIn: selectedBuyIn }
      );
      showCreateRoomStep("game");
    });
    $("alk-chipB").addEventListener("click", function () { onAlkChipTap("black"); });
    $("alk-chipW").addEventListener("click", function () { onAlkChipTap("white"); });
    $("alk-random-start-btn").addEventListener("click", startAlkWithRandomMap);
    $("alk-select-start-btn").addEventListener("click", openAlkMapStartPicker);
    var alkSwapBtn = $("alk-swap-btn");
    if (alkSwapBtn) alkSwapBtn.addEventListener("click", function () { requestSeatSwap("alk"); });
    $("alk-again").addEventListener("click", function () { if (alkSolo) { if (A.mode === "territory") startTerritorySolo(); else startAlkSolo(); } else requestAlkBegin(); });

    soundMuted = localStorage.getItem("omok_mute") === "1";
    function syncMuteIcons() { var t = soundMuted ? "🔇 소리 꺼짐" : "🔊 소리 켜짐"; if ($("menu-sound-btn")) $("menu-sound-btn").textContent = t; }
    function setSoundMuted(nextMuted) {
      soundMuted = !!nextMuted;
      localStorage.setItem("omok_mute", soundMuted ? "1" : "0");
      syncMuteIcons();
      var ctrl = activeController();
      if (ctrl && ctrl.syncAudio) ctrl.syncAudio();
      if (!soundMuted) { initAudio(); playStone(); }
    }
    function toggleMute() {
      setSoundMuted(!soundMuted);
    }
    window.DongneSound = {
      isMuted: function () { return soundMuted; },
      setMuted: setSoundMuted,
      toggle: toggleMute,
      sync: syncMuteIcons
    };
    syncMuteIcons();
    $("menu-sound-btn").addEventListener("click", toggleMute);
    $("catch-preview-menu-btn").addEventListener("click", function () {
      $("menu-modal").classList.add("hidden");
      updateCatchPreviewUrl("waiting", "desktop");
      startCatchmindUiPreview();
    });
    $("relay-preview-menu-btn").addEventListener("click", function () {
      $("menu-modal").classList.add("hidden");
      updateRelayPreviewUrl("waiting", "desktop");
      startRelayUiPreview();
    });

    // 자동로그인 등으로 로그인 클릭이 없어도, 첫 사용자 상호작용에 소리 활성화(브라우저 자동재생 정책 해제)
    function unlockAudio() {
      if (lobbyAudioOnHold) return;
      initAudio();
      if (audioCtx && audioCtx.state === "suspended" && audioCtx.resume) audioCtx.resume();
      if (audioCtx && audioCtx.state === "running") {
        ["pointerdown", "touchend", "click"].forEach(function (ev) { document.removeEventListener(ev, unlockAudio, true); });
      }
    }
    ["pointerdown", "touchend", "click"].forEach(function (ev) { document.addEventListener(ev, unlockAudio, true); });

    if (!startLocalAlkMapPreview()) tryAutoLogin();
  }

  window.__omok = {
    G: G, me: me, render: render, submitMove: submitMove, Renju: Renju,
    _applyState: applyState, _snapshot: snapshot, _overlay: pushOverlay, _replay: openReplay,
    get amHost() { return amHost; }, get roster() { return roster; }, get netMode() { return netMode; }
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bind);
  else bind();
})();
