/**
 * Smile Video Call (微笑視訊) - 核心邏輯
 * 專為高齡長輩量身設計：零阻力大按鈕、微光防烙印時鐘防呆喚醒、家庭相簿最大化輪播、Jitsi 視訊與語音雙模式、LINE 即時中繼推播
 */

class SmileVideoCallApp {
  constructor() {
    this.currentRole = this.getInitialRole();
    this.config = this.loadConfig();
    this.currentCallApi = null;
    this.wakeLock = null;
    this.audioCtx = null;
    this.isCallActive = false;
    this.currentCallPeerName = null;
    this.currentRoomName = null;
    this.currentCallType = "video"; // 'video' | 'audio'
    this.pendingIncomingCallType = "video";
    this.pendingIncomingAvatarUrl = null;
    this.ringInterval = null;
    this.connectingTimeout = null;
    this.eventSource = null;
    this.incomingCountdownTimer = null;
    this.currentIncomingPayload = null;

    // 喚醒防呆冷卻時間戳（避免喚醒微光時鐘瞬間直接觸發底下的通話按鈕）
    this.justWokeUpUntil = 0;
    this.screensaverTimer = null;

    // 相簿輪播狀態與 10 分鐘自動休眠計時器
    this.currentAlbumIndex = 0;
    this.albumAutoplayTimer = null;
    this.albumTenMinuteTimer = null;

    this.dom = {
      appTitle: document.getElementById("app-title"),
      appSubtitle: document.getElementById("app-subtitle"),
      currentRoleName: document.getElementById("current-role-name"),
      clockTime: document.getElementById("clock-time"),
      clockDate: document.getElementById("clock-date"),
      contactsGrid: document.getElementById("contacts-grid"),
      homeView: document.getElementById("home-view"),
      callView: document.getElementById("call-view"),
      jitsiContainer: document.getElementById("jitsi-container"),
      connectingOverlay: document.getElementById("connecting-overlay"),
      connectingAvatar: document.getElementById("connecting-avatar"),
      connectingName: document.getElementById("connecting-name"),
      connectingTip: document.getElementById("connecting-tip"),
      btnCancelCall: document.getElementById("btn-cancel-call"),
      btnFloatingHangup: document.getElementById("btn-floating-hangup"),
      btnSwitchRole: document.getElementById("btn-switch-role"),
      btnForceReload: document.getElementById("btn-force-reload"),
      btnHomeScreensaver: document.getElementById("btn-home-screensaver"),
      btnToggleFullscreen: document.getElementById("btn-toggle-fullscreen"),
      roleModal: document.getElementById("role-modal"),
      btnCloseRoleModal: document.getElementById("btn-close-role-modal"),
      btnOpenSettings: document.getElementById("btn-open-settings"),
      settingsModal: document.getElementById("settings-modal"),
      btnCloseSettings: document.getElementById("btn-close-settings"),
      btnSaveSettings: document.getElementById("btn-save-settings"),
      statusDot: document.getElementById("status-dot"),
      connectionStatus: document.getElementById("connection-status"),
      // 來電與自動接聽元件
      incomingOverlay: document.getElementById("incoming-call-overlay"),
      incomingAvatar: document.getElementById("incoming-avatar"),
      incomingTitle: document.getElementById("incoming-title"),
      incomingCountdownNum: document.getElementById("incoming-countdown-num"),
      btnAnswerCall: document.getElementById("btn-answer-call"),
      btnDeclineCall: document.getElementById("btn-decline-call"),
      btnTestIncoming: document.getElementById("btn-test-incoming"),
      // 通話中提示元件
      busyOverlay: document.getElementById("busy-overlay"),
      busyDesc: document.getElementById("busy-desc"),
      btnCloseBusy: document.getElementById("btn-close-busy"),
      // 微光待機時鐘遮罩
      screensaverOverlay: document.getElementById("screensaver-overlay"),
      screensaverClockTime: document.getElementById("screensaver-clock-time"),
      screensaverClockDate: document.getElementById("screensaver-clock-date"),
      btnTriggerScreensaver: document.getElementById("btn-trigger-screensaver"),
      // 相簿瀏覽 Modal 元件（相片最大化、無文字、扁平單色指示點）
      albumModal: document.getElementById("album-modal"),
      albumViewport: document.getElementById("album-viewport"),
      albumCurrentImg: document.getElementById("album-current-img"),
      albumDots: document.getElementById("album-dots"),
      btnAlbumPrev: document.getElementById("btn-album-prev"),
      btnAlbumNext: document.getElementById("btn-album-next"),
      btnCloseAlbum: document.getElementById("btn-close-album"),
      // 純語音通話專屬頭像畫面
      audioCallStage: document.getElementById("audio-call-stage"),
      audioCallAvatar: document.getElementById("audio-call-avatar"),
      audioCallPeerName: document.getElementById("audio-call-peer-name"),
      audioCallStatus: document.getElementById("audio-call-status"),
      // 晚輩端一鍵安裝至手機桌面元件
      pwaInstallBanner: document.getElementById("pwa-install-banner"),
      btnInstallPwa: document.getElementById("btn-install-pwa"),
      installBtnText: document.getElementById("install-btn-text"),
      btnDismissInstall: document.getElementById("btn-dismiss-install"),
      pwaInstallModal: document.getElementById("pwa-install-modal"),
      pwaInstallGuideBody: document.getElementById("pwa-install-guide-body"),
      btnCloseInstallModal: document.getElementById("btn-close-install-modal"),
      btnGotItInstall: document.getElementById("btn-got-it-install")
    };

    this.deferredInstallPrompt = null;
    this.installBannerDismissed = false;

    this.init();
  }

  // ==========================================
  // 初始化流程
  // ==========================================
  init() {
    this.initViewportHeight();
    this.initBackNavigationGuard();
    this.initFullscreenHandler();
    this.initPwaInstallHandler();
    this.initClock();
    this.renderCurrentRoleView();
    this.bindEvents();
    this.initAlbum();
    this.initScreensaver();
    this.requestWakeLock();
    this.registerServiceWorker();
    this.requestWebNotificationPermission();
    this.startIncomingCallListener();
    this.checkAutoJoin();
    this.syncAlbumPhotosFromCloud(); // 雲端自動同步 Google 相簿最新相片
  }

  // 防返回誤退機制：攔截平板左側/右側滑動返回手勢與返回鍵，避免釘選模式下退回藍底啟動畫面
  initBackNavigationGuard() {
    const pushGuardState = () => {
      try {
        if (!window.history.state || !window.history.state.smileGuard) {
          window.history.pushState({ smileGuard: true }, "", window.location.href);
        }
      } catch (e) {}
    };

    pushGuardState();

    // 首次使用者互動後再確保寫入一次受信任的歷史紀錄節點（通過 Chrome 的 history intervention 檢查）
    const ensureGuardOnGesture = () => {
      pushGuardState();
    };
    window.addEventListener("pointerdown", ensureGuardOnGesture, { capture: true, passive: true });
    window.addEventListener("touchstart", ensureGuardOnGesture, { capture: true, passive: true });

    window.addEventListener("popstate", () => {
      // 若正在看家庭相簿，返回手勢改為關閉相簿
      if (this.dom.albumModal && !this.dom.albumModal.classList.contains("hidden")) {
        this.closeAlbumModal();
      } else if (this.dom.roleModal && !this.dom.roleModal.classList.contains("hidden")) {
        this.closeRoleModal();
      } else if (this.dom.screensaverOverlay && !this.dom.screensaverOverlay.classList.contains("hidden")) {
        this.wakeFromScreensaver();
      }
      // 永遠留在微笑視訊主頁，不退出 WebAPK 至藍底啟動畫面
      try {
        window.history.pushState({ smileGuard: true }, "", window.location.href);
      } catch (e) {}
    });
  }

  // 晚輩端專屬：一鍵安裝至手機桌面 (Android 原生彈窗 + iOS/LINE 智慧指引)
  initPwaInstallHandler() {
    // 1. 若在 LINE 內建瀏覽器中開啟且網址未帶 openExternalBrowser=1，自動補上以跳轉系統瀏覽器
    const ua = navigator.userAgent || "";
    const isLineApp = /Line\//i.test(ua);
    if (isLineApp && !window.location.search.includes("openExternalBrowser=1")) {
      const extUrl = new URL(window.location.href);
      extUrl.searchParams.set("openExternalBrowser", "1");
      window.location.replace(extUrl.toString());
      return;
    }

    // 2. 攔截 Android Chrome 的原生安裝事件 (beforeinstallprompt)
    window.addEventListener("beforeinstallprompt", (e) => {
      e.preventDefault();
      this.deferredInstallPrompt = e;
      this.updatePwaInstallBannerVisibility();
    });

    // 安裝成功後自動隱藏橫幅
    window.addEventListener("appinstalled", () => {
      this.deferredInstallPrompt = null;
      if (this.dom.pwaInstallBanner) {
        this.dom.pwaInstallBanner.classList.add("hidden");
      }
    });

    // 點擊「點此將微笑視訊安裝到手機桌面」
    if (this.dom.btnInstallPwa) {
      this.dom.btnInstallPwa.addEventListener("click", async () => {
        this.playTapSound();
        // Android Chrome 支援一鍵原生安裝彈窗
        if (this.deferredInstallPrompt) {
          this.deferredInstallPrompt.prompt();
          const { outcome } = await this.deferredInstallPrompt.userChoice;
          if (outcome === "accepted") {
            this.deferredInstallPrompt = null;
            this.dom.pwaInstallBanner.classList.add("hidden");
          }
          return;
        }
        // iPhone (iOS Safari) 或其他瀏覽器：彈出對應的圖文步驟指引
        this.openPwaInstallGuideModal();
      });
    }

    if (this.dom.btnDismissInstall) {
      this.dom.btnDismissInstall.addEventListener("click", (e) => {
        e.stopPropagation();
        this.installBannerDismissed = true;
        this.dom.pwaInstallBanner.classList.add("hidden");
      });
    }

    const closeInstallModal = () => {
      if (this.dom.pwaInstallModal) {
        this.dom.pwaInstallModal.classList.add("hidden");
      }
    };
    if (this.dom.btnCloseInstallModal) {
      this.dom.btnCloseInstallModal.addEventListener("click", closeInstallModal);
    }
    if (this.dom.btnGotItInstall) {
      this.dom.btnGotItInstall.addEventListener("click", closeInstallModal);
    }
    if (this.dom.pwaInstallModal) {
      this.dom.pwaInstallModal.addEventListener("click", (e) => {
        if (e.target === this.dom.pwaInstallModal) closeInstallModal();
      });
    }

    this.updatePwaInstallBannerVisibility();
  }

  // 檢查是否為已安裝的桌面獨立模式
  isRunningStandalone() {
    return (
      window.matchMedia("(display-mode: standalone)").matches ||
      window.matchMedia("(display-mode: fullscreen)").matches ||
      window.navigator.standalone === true
    );
  }

  // 更新晚輩端「一鍵安裝到手機桌面」橫幅顯示狀態（長輩平板端或已安裝時永遠隱藏）
  updatePwaInstallBannerVisibility() {
    if (!this.dom.pwaInstallBanner) return;
    if (this.currentRole === "axiao" || this.isRunningStandalone() || this.installBannerDismissed) {
      this.dom.pwaInstallBanner.classList.add("hidden");
      return;
    }

    const roleData = this.config.roles[this.currentRole];
    const roleName = roleData ? roleData.name : "";
    const targetLabel = this.currentRole === "pengjun" ? "阿笑奶奶" : "阿笑媽媽";
    if (this.dom.installBtnText) {
      this.dom.installBtnText.textContent = `點此將「${roleName}直通${targetLabel}」加到手機桌面`;
    }
    this.dom.pwaInstallBanner.classList.remove("hidden");
  }

  // 顯示 iPhone / Android 專屬安裝教學 Modal
  openPwaInstallGuideModal() {
    if (!this.dom.pwaInstallModal || !this.dom.pwaInstallGuideBody) return;
    const ua = navigator.userAgent || "";
    const isIOS = /iPhone|iPad|iPod/i.test(ua);
    const isLine = /Line\//i.test(ua);
    const roleData = this.config.roles[this.currentRole];
    const roleName = roleData ? roleData.name : "專屬";

    if (isLine) {
      this.dom.pwaInstallGuideBody.innerHTML = `
        <div style="background:#fff7ed;border:1.5px solid #fdba74;border-radius:12px;padding:14px;margin-bottom:12px;color:#9a3412;">
          <strong>⚠️ 您目前在 LINE 內建視窗中</strong><br>
          請先點選畫面右下角的 <strong>「以預設瀏覽器開啟」</strong>（Safari 或 Chrome），即可將【${roleName}】專屬視訊鈕加到手機桌面！
        </div>
      `;
    } else if (isIOS) {
      this.dom.pwaInstallGuideBody.innerHTML = `
        <p style="margin-bottom:12px;color:#334155;">只要 2 步，即可在 iPhone 桌面建立<strong>【${roleName}】專屬一鍵視訊按鈕</strong>：</p>
        <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:14px;margin-bottom:10px;">
          <strong>第一步：</strong> 點擊 Safari 螢幕最下方的 <strong>「分享圖示 📤」</strong>（方框向上箭頭）。
        </div>
        <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:14px;">
          <strong>第二步：</strong> 選單往下滑，點選 <strong>「加入主畫面 ➕」</strong>，再點右上角 <strong>「新增」</strong> 就完成了！
        </div>
      `;
    } else {
      this.dom.pwaInstallGuideBody.innerHTML = `
        <p style="margin-bottom:12px;color:#334155;">只要 2 步，即可在手機桌面建立<strong>【${roleName}】專屬一鍵視訊按鈕</strong>：</p>
        <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:14px;margin-bottom:10px;">
          <strong>第一步：</strong> 點擊瀏覽器右上角的 <strong>「⋮」選單圖示</strong>。
        </div>
        <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:14px;">
          <strong>第二步：</strong> 點選 <strong>「安裝應用程式」</strong>（或 <strong>「加到主畫面」</strong>）即可完成！
        </div>
      `;
    }

    this.dom.pwaInstallModal.classList.remove("hidden");
  }

  // 自動全螢幕與手動全螢幕切換（首觸自動全螢幕，徹底隱藏 Android 系統狀態列）
  initFullscreenHandler() {
    const requestFs = () => {
      const docEl = document.documentElement;
      const rfs =
        docEl.requestFullscreen ||
        docEl.webkitRequestFullscreen ||
        docEl.mozRequestFullScreen ||
        docEl.msRequestFullscreen;
      if (rfs && !document.fullscreenElement && !document.webkitFullscreenElement) {
        rfs.call(docEl).catch((err) => {
          console.log("全螢幕請求略過（瀏覽器策略需首觸互動）:", err);
        });
      }
    };

    // 首次點擊或觸控畫面任意位置時自動進入全螢幕
    const onFirstUserGesture = () => {
      requestFs();
      window.removeEventListener("click", onFirstUserGesture, true);
      window.removeEventListener("touchstart", onFirstUserGesture, true);
      window.removeEventListener("pointerdown", onFirstUserGesture, true);
    };

    window.addEventListener("click", onFirstUserGesture, true);
    window.addEventListener("touchstart", onFirstUserGesture, true);
    window.addEventListener("pointerdown", onFirstUserGesture, true);

    // 頂部全螢幕按鈕手動切換
    if (this.dom.btnToggleFullscreen) {
      this.dom.btnToggleFullscreen.addEventListener("click", (e) => {
        e.stopPropagation();
        this.playTapSound();
        if (!document.fullscreenElement && !document.webkitFullscreenElement) {
          requestFs();
        } else {
          const exitFs =
            document.exitFullscreen ||
            document.webkitExitFullscreen ||
            document.mozCancelFullScreen ||
            document.msExitFullscreen;
          if (exitFs) {
            exitFs.call(document).catch(() => {});
          }
        }
      });
    }

    const updateFsTitle = () => {
      const isFull = !!(document.fullscreenElement || document.webkitFullscreenElement);
      if (this.dom.btnToggleFullscreen) {
        this.dom.btnToggleFullscreen.title = isFull ? "退出全螢幕" : "切換全螢幕模式（隱藏狀態列）";
      }
    };
    document.addEventListener("fullscreenchange", updateFsTitle);
    document.addEventListener("webkitfullscreenchange", updateFsTitle);
  }

  // 動態適配平板可視高度（徹底解決平板重新整理後網址列/工具列將底欄擠出螢幕外的問題）
  initViewportHeight() {
    const setAppHeight = () => {
      const vh = window.innerHeight;
      document.documentElement.style.setProperty("--app-height", `${vh}px`);
    };
    window.addEventListener("resize", setAppHeight);
    window.addEventListener("orientationchange", () => setTimeout(setAppHeight, 150));
    setAppHeight();
  }

  // 檢查 URL 是否帶有快速連線參數 (如點擊通知訊息直通)
  checkAutoJoin() {
    const params = new URLSearchParams(window.location.search);
    const joinTarget = params.get("join");
    const callType = params.get("callType") || "video";

    if (joinTarget) {
      const roleData = this.config.roles[this.currentRole] || this.config.roles.axiao;
      const targetContact = roleData.contacts.find((c) => c.id === joinTarget || (c.name && c.name.includes(joinTarget)));
      if (targetContact) {
        console.log("偵測到快速連線參數，自動進入房間:", targetContact.roomName, "模式:", callType);
        setTimeout(() => {
          this.joinConferenceRoom(targetContact.roomName, targetContact.name, callType, targetContact.avatarUrl);
        }, 500);
      }
    }
  }

  // 取得目前身分 (優先讀取 URL query ?u=xxx，次之讀取 localStorage)
  getInitialRole() {
    const params = new URLSearchParams(window.location.search);
    let urlRole = params.get("u");
    if (urlRole === "xiaojun") urlRole = "pengjun";
    if (urlRole && ["axiao", "ali", "along", "yijing", "pengjun", "achang"].includes(urlRole)) {
      localStorage.setItem("smile_call_current_role", urlRole);
      return urlRole;
    }

    let savedRole = localStorage.getItem("smile_call_current_role");
    if (savedRole === "xiaojun") savedRole = "pengjun";
    if (savedRole && ["axiao", "ali", "along", "yijing", "pengjun", "achang"].includes(savedRole)) {
      return savedRole;
    }

    return "axiao";
  }

  // 讀取設定檔
  loadConfig() {
    let config = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
    try {
      const saved = localStorage.getItem("smile_call_config_v8");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (!parsed.jitsiDomain || parsed.jitsiDomain === "meet.jit.si") {
          parsed.jitsiDomain = "jitsi.riot.im";
        }
        if (parsed.defaultWebhookUrl && parsed.defaultWebhookUrl.includes("discord.com")) {
          parsed.defaultWebhookUrl = DEFAULT_CONFIG.defaultWebhookUrl;
        }
        if (!parsed.roles?.axiao?.contacts || parsed.roles.axiao.contacts.length < 7) {
          parsed.roles.axiao.contacts = DEFAULT_CONFIG.roles.axiao.contacts;
        }
        // 確保最新真人頭貼、名稱（阿禮、阿龍、宜靜、芃君、阿昌）與相簿封面更新為最新設定
        parsed.roles.axiao.contacts = DEFAULT_CONFIG.roles.axiao.contacts;
        parsed.roles.ali = DEFAULT_CONFIG.roles.ali;
        parsed.roles.along = DEFAULT_CONFIG.roles.along;
        parsed.roles.yijing = DEFAULT_CONFIG.roles.yijing;
        parsed.roles.pengjun = DEFAULT_CONFIG.roles.pengjun;
        parsed.roles.achang = DEFAULT_CONFIG.roles.achang;
        parsed.roles.xiaojun = DEFAULT_CONFIG.roles.pengjun;
        // 若儲存的相片數量少於預設設定，優先升級為預設相片
        if (!parsed.albumPhotos || parsed.albumPhotos.length < DEFAULT_CONFIG.albumPhotos.length) {
          parsed.albumPhotos = DEFAULT_CONFIG.albumPhotos;
        }
        config = parsed;
      }
    } catch (e) {
      console.warn("無法讀取本機設定，改用預設設定", e);
    }

    // 優先讀取雲端快取最新相片清單
    try {
      const cached = localStorage.getItem("smile_call_cached_album_photos");
      if (cached) {
        const cachedPhotos = JSON.parse(cached);
        if (Array.isArray(cachedPhotos) && cachedPhotos.length >= DEFAULT_CONFIG.albumPhotos.length) {
          config.albumPhotos = cachedPhotos;
        }
      }
    } catch (_) {}

    return config;
  }

  saveConfig(newConfig) {
    this.config = newConfig;
    localStorage.setItem("smile_call_config_v8", JSON.stringify(newConfig));
    this.renderCurrentRoleView();
  }

  switchRole(roleId) {
    if (!this.config.roles[roleId]) return;
    this.currentRole = roleId;
    localStorage.setItem("smile_call_current_role", roleId);

    const newUrl = new URL(window.location);
    newUrl.searchParams.set("u", roleId);
    window.history.replaceState({}, "", newUrl);

    this.renderCurrentRoleView();
    this.closeRoleModal();
    this.startIncomingCallListener();
  }

  // ==========================================
  // 頂部時鐘與待機微光時鐘更新
  // ==========================================
  initClock() {
    const updateTime = () => {
      const now = new Date();
      const hours = String(now.getHours()).padStart(2, "0");
      const minutes = String(now.getMinutes()).padStart(2, "0");
      const timeStr = `${hours}:${minutes}`;

      const month = now.getMonth() + 1;
      const date = now.getDate();
      const dayNames = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"];
      const dayStr = dayNames[now.getDay()];
      const dateStr = `${month}月${date}日 ${dayStr}`;

      if (this.dom.clockTime) this.dom.clockTime.textContent = timeStr;
      if (this.dom.clockDate) this.dom.clockDate.textContent = dateStr;

      // 同步更新微光時鐘
      if (this.dom.screensaverClockTime) this.dom.screensaverClockTime.textContent = timeStr;
      if (this.dom.screensaverClockDate) this.dom.screensaverClockDate.textContent = dateStr;
    };

    updateTime();
    setInterval(updateTime, 1000);
  }

  // ==========================================
  // 長輩微光待機時鐘與防呆喚醒機制 (Anti-Dialing Screensaver)
  // ==========================================
  initScreensaver() {
    const resetIdleTimer = () => {
      clearTimeout(this.screensaverTimer);

      // 通話中、來電中或相簿輪播中不進入微光時鐘
      if (this.isCallActive ||
          !this.dom.incomingOverlay.classList.contains("hidden") ||
          !this.dom.albumModal.classList.contains("hidden")) {
        return;
      }

      // 閒置 3 分鐘後自動進入微光待機時鐘
      this.screensaverTimer = setTimeout(() => {
        this.enterScreensaver();
      }, 3 * 60 * 1000);
    };

    // 監聽一般使用者活動以重設閒置計時
    ["touchstart", "pointerdown", "mousemove", "keydown"].forEach((evt) => {
      window.addEventListener(evt, resetIdleTimer, { passive: true });
    });

    // 核心防呆：捕捉階段全局攔截喚醒瞬間的點擊事件，徹底避免觸發底下的撥號按鈕！
    const blockClickIfWaking = (e) => {
      if (Date.now() < this.justWokeUpUntil) {
        e.stopPropagation();
        e.preventDefault();
        console.log("防呆攔截：已阻止微光時鐘喚醒瞬間之點擊事件傳遞");
      }
    };

    window.addEventListener("click", blockClickIfWaking, true);
    window.addEventListener("touchend", blockClickIfWaking, true);
    window.addEventListener("pointerup", blockClickIfWaking, true);

    // 點擊微光遮罩本身喚醒
    if (this.dom.screensaverOverlay) {
      ["pointerdown", "touchstart", "click"].forEach((evt) => {
        this.dom.screensaverOverlay.addEventListener(evt, (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.wakeUpScreensaver();
        });
      });
    }

    resetIdleTimer();
  }

  enterScreensaver() {
    if (this.isCallActive ||
        !this.dom.incomingOverlay.classList.contains("hidden") ||
        !this.dom.albumModal.classList.contains("hidden")) {
      return;
    }
    if (this.dom.screensaverOverlay) {
      this.dom.screensaverOverlay.classList.remove("hidden");
    }
  }

  wakeUpScreensaver() {
    if (!this.dom.screensaverOverlay || this.dom.screensaverOverlay.classList.contains("hidden")) {
      return;
    }
    this.dom.screensaverOverlay.classList.add("hidden");
    // 設定 800ms 喚醒冷卻時間，期間內任何聯絡人卡片點擊皆無效
    this.justWokeUpUntil = Date.now() + 800;
  }

  // ==========================================
  // 家庭相簿功能 (Google 相簿最大化、手勢滑動、不休眠、10分鐘自動進入微光模式)
  // ==========================================
  initAlbum() {
    if (!this.dom.albumModal) return;

    // 前一張 / 後一張按鈕
    if (this.dom.btnAlbumPrev) {
      this.dom.btnAlbumPrev.addEventListener("click", (e) => {
        e.stopPropagation();
        this.prevAlbumPhoto();
      });
    }

    if (this.dom.btnAlbumNext) {
      this.dom.btnAlbumNext.addEventListener("click", (e) => {
        e.stopPropagation();
        this.nextAlbumPhoto();
      });
    }

    // 關閉相簿
    if (this.dom.btnCloseAlbum) {
      this.dom.btnCloseAlbum.addEventListener("click", (e) => {
        e.stopPropagation();
        this.closeAlbumModal();
      });
    }

    // 觸控手勢滑動上下張支援 (Swipe Left / Right)
    if (this.dom.albumViewport) {
      let touchStartX = 0;
      let touchStartY = 0;

      this.dom.albumViewport.addEventListener("touchstart", (e) => {
        if (e.touches && e.touches[0]) {
          touchStartX = e.touches[0].clientX;
          touchStartY = e.touches[0].clientY;
        }
      }, { passive: true });

      this.dom.albumViewport.addEventListener("touchend", (e) => {
        if (e.changedTouches && e.changedTouches[0]) {
          const touchEndX = e.changedTouches[0].clientX;
          const touchEndY = e.changedTouches[0].clientY;
          const diffX = touchEndX - touchStartX;
          const diffY = touchEndY - touchStartY;

          // 判定為水平滑動且位移大於 40px
          if (Math.abs(diffX) > Math.abs(diffY) && Math.abs(diffX) > 40) {
            if (diffX < 0) {
              this.nextAlbumPhoto();
            } else {
              this.prevAlbumPhoto();
            }
          }
        }
      }, { passive: true });

      // 桌機/滑鼠拖曳滑動支援
      let mouseStartX = 0;
      let isMouseDown = false;

      this.dom.albumViewport.addEventListener("mousedown", (e) => {
        isMouseDown = true;
        mouseStartX = e.clientX;
      });

      this.dom.albumViewport.addEventListener("mouseup", (e) => {
        if (!isMouseDown) return;
        isMouseDown = false;
        const diffX = e.clientX - mouseStartX;
        if (Math.abs(diffX) > 50) {
          if (diffX < 0) this.nextAlbumPhoto();
          else this.prevAlbumPhoto();
        }
      });

      this.dom.albumViewport.addEventListener("mouseleave", () => {
        isMouseDown = false;
      });
    }

    // 鍵盤左右鍵與 ESC 鍵支援
    window.addEventListener("keydown", (e) => {
      if (!this.dom.albumModal.classList.contains("hidden")) {
        if (e.key === "ArrowLeft") this.prevAlbumPhoto();
        else if (e.key === "ArrowRight") this.nextAlbumPhoto();
        else if (e.key === "Escape") this.closeAlbumModal();
      }
    });
  }

  openAlbumModal() {
    if (Date.now() < this.justWokeUpUntil) return;
    this.dom.albumModal.classList.remove("hidden");
    this.currentAlbumIndex = 0;
    this.renderAlbumPhoto();
    this.startAlbumAutoplay();
    this.requestWakeLock(); // 相簿輪播時維持不休眠功能
    this.startAlbumTenMinuteTimer(); // 10 分鐘後自動返回主畫面並進入微光模式
    this.syncAlbumPhotosFromCloud(); // 開啟相簿時自動檢查雲端是否有新上傳相片
  }

  // 10 分鐘自動休眠進入微光模式計時器
  startAlbumTenMinuteTimer() {
    if (this.albumTenMinuteTimer) clearTimeout(this.albumTenMinuteTimer);
    this.albumTenMinuteTimer = setTimeout(() => {
      console.log("相簿播放滿 10 分鐘，自動返回主畫面並進入微光模式");
      this.closeAlbumModal();
      this.enterScreensaver();
    }, 10 * 60 * 1000);
  }

  closeAlbumModal() {
    if (this.albumTenMinuteTimer) {
      clearTimeout(this.albumTenMinuteTimer);
      this.albumTenMinuteTimer = null;
    }
    this.stopAlbumAutoplay();
    this.dom.albumModal.classList.add("hidden");
  }

  renderAlbumPhoto() {
    const photos = this.config.albumPhotos || [];
    if (!photos.length) return;

    if (this.currentAlbumIndex >= photos.length) this.currentAlbumIndex = 0;
    if (this.currentAlbumIndex < 0) this.currentAlbumIndex = photos.length - 1;

    const photo = photos[this.currentAlbumIndex];

    // 平滑淡入切換效果
    if (this.dom.albumCurrentImg) {
      this.dom.albumCurrentImg.style.opacity = "0.3";
      this.dom.albumCurrentImg.src = photo.url;
      this.dom.albumCurrentImg.onload = () => {
        this.dom.albumCurrentImg.style.opacity = "1";
      };
    }

    // 渲染底部單色扁平指示點（無立體效果）
    if (this.dom.albumDots) {
      this.dom.albumDots.innerHTML = "";
      photos.forEach((_, idx) => {
        const dot = document.createElement("button");
        dot.className = `album-dot ${idx === this.currentAlbumIndex ? "active" : ""}`;
        dot.setAttribute("aria-label", `跳至第 ${idx + 1} 張相片`);
        dot.addEventListener("click", (e) => {
          e.stopPropagation();
          this.currentAlbumIndex = idx;
          this.renderAlbumPhoto();
          this.startAlbumTenMinuteTimer();
        });
        this.dom.albumDots.appendChild(dot);
      });
    }
  }

  nextAlbumPhoto() {
    const photos = this.config.albumPhotos || [];
    if (!photos.length) return;
    this.currentAlbumIndex = (this.currentAlbumIndex + 1) % photos.length;
    this.renderAlbumPhoto();
    this.startAlbumTenMinuteTimer();
  }

  prevAlbumPhoto() {
    const photos = this.config.albumPhotos || [];
    if (!photos.length) return;
    this.currentAlbumIndex = (this.currentAlbumIndex - 1 + photos.length) % photos.length;
    this.renderAlbumPhoto();
    this.startAlbumTenMinuteTimer();
  }

  startAlbumAutoplay() {
    this.stopAlbumAutoplay();
    this.albumAutoplayTimer = setInterval(() => {
      this.nextAlbumPhoto();
    }, 5000);
  }

  stopAlbumAutoplay() {
    if (this.albumAutoplayTimer) {
      clearInterval(this.albumAutoplayTimer);
      this.albumAutoplayTimer = null;
    }
  }

  // ==========================================
  // Google 相簿雲端中繼自動同步
  // ==========================================
  async syncAlbumPhotosFromCloud() {
    const webhookUrl = this.config.defaultWebhookUrl;
    if (!webhookUrl || !webhookUrl.includes("script.google.com")) return;

    try {
      const syncUrl = `${webhookUrl}${webhookUrl.includes("?") ? "&" : "?"}action=photos`;
      const res = await fetch(syncUrl, { method: "GET" });
      if (!res.ok) return;
      const data = await res.json();
      if (data && data.status === "success" && Array.isArray(data.photos) && data.photos.length > 0) {
        console.log("成功從 Google 相簿雲端中繼同步最新相片:", data.photos.length, "張");
        this.config.albumPhotos = data.photos;

        // 儲存至本地快取
        try {
          localStorage.setItem("smile_call_cached_album_photos", JSON.stringify(data.photos));
        } catch (_) {}

        // 若目前相簿正在展示中，即時重新計算與渲染指示點
        if (this.dom.albumModal && !this.dom.albumModal.classList.contains("hidden")) {
          if (this.currentAlbumIndex >= data.photos.length) {
            this.currentAlbumIndex = 0;
          }
          this.renderAlbumPhoto();
        }
      }
    } catch (err) {
      console.warn("Google 相簿雲端同步略過（使用本機快取）:", err);
    }
  }

  // ==========================================
  // 音效合成 (Web Audio API)
  // ==========================================
  getAudioContext() {
    if (!this.audioCtx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.audioCtx = new AudioCtx();
    }
    if (this.audioCtx.state === "suspended") {
      this.audioCtx.resume();
    }
    return this.audioCtx;
  }

  playTapSound() {
    try {
      const ctx = this.getAudioContext();
      const notes = [523.25, 659.25, 783.99]; // C5, E5, G5
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "triangle"; // 泛音豐富，穿透力強
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.7, ctx.currentTime + idx * 0.08); // 點擊音量大幅提升 (0.15 -> 0.7)
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.08 + 0.3);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + idx * 0.08);
        osc.stop(ctx.currentTime + idx * 0.08 + 0.35);
      });
    } catch (e) {}
  }

  startRingingSound() {
    this.stopRingingSound();

    if ("vibrate" in navigator) {
      try { navigator.vibrate([500, 250, 500, 250, 1000]); } catch (e) {}
    }

    const playRing = () => {
      try {
        const ctx = this.getAudioContext();
        if (ctx.state === "suspended") ctx.resume();

        // 建立高保真動態壓縮器（防止大音量破音，同時將感知響度最大化）
        const compressor = ctx.createDynamicsCompressor();
        compressor.threshold.setValueAtTime(-12, ctx.currentTime);
        compressor.knee.setValueAtTime(10, ctx.currentTime);
        compressor.ratio.setValueAtTime(6, ctx.currentTime);
        compressor.attack.setValueAtTime(0.003, ctx.currentTime);
        compressor.release.setValueAtTime(0.12, ctx.currentTime);
        compressor.connect(ctx.destination);

        // 主增益節點（音量由原先 0.2 大幅拉升至 0.95，提升近 5 倍響度）
        const masterGain = ctx.createGain();
        masterGain.gain.setValueAtTime(0.95, ctx.currentTime);
        masterGain.connect(compressor);

        // 專為長輩聽力頻段調校之「清脆穿透型雙音和弦電話鈴聲」
        // 第一聲 Ding (784Hz [G5] + 1046.5Hz [C6]) -> 第二聲 Dong (659Hz [E5] + 880Hz [A5])
        const chords = [
          { time: 0.0, freqs: [784.0, 1046.5], duration: 0.55 },
          { time: 0.55, freqs: [659.25, 880.0, 1318.5], duration: 0.85 }
        ];

        chords.forEach((chord) => {
          chord.freqs.forEach((freq, idx) => {
            const osc = ctx.createOscillator();
            const toneGain = ctx.createGain();
            osc.type = idx === 0 ? "triangle" : "sine";
            osc.frequency.setValueAtTime(freq, ctx.currentTime + chord.time);

            const startT = ctx.currentTime + chord.time;
            const endT = startT + chord.duration;

            toneGain.gain.setValueAtTime(0.001, startT);
            toneGain.gain.linearRampToValueAtTime(0.85, startT + 0.04);
            toneGain.gain.exponentialRampToValueAtTime(0.001, endT);

            osc.connect(toneGain);
            toneGain.connect(masterGain);

            osc.start(startT);
            osc.stop(endT + 0.05);
          });
        });
      } catch (e) {}
    };

    playRing();
    this.ringInterval = setInterval(playRing, 2600);
  }

  stopRingingSound() {
    if (this.ringInterval) {
      clearInterval(this.ringInterval);
      this.ringInterval = null;
    }
  }

  // 廣播通訊信號（優先經由 GAS 後端中繼轉發至 ntfy.sh，徹底繞過 ntfy.sh 封鎖瀏覽器 POST 40399）
  async broadcastSignal(payload) {
    const topic = this.config.signalTopic || "smile-axiao-call-78vince";
    const relayUrl =
      (this.config.defaultWebhookUrl && this.config.defaultWebhookUrl.includes("script.google.com"))
        ? this.config.defaultWebhookUrl
        : (typeof LINE_FAMILY_WEBHOOK_URL !== "undefined" ? LINE_FAMILY_WEBHOOK_URL : "");

    if (relayUrl && relayUrl.includes("script.google.com")) {
      try {
        const res = await fetch(relayUrl, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=UTF-8" },
          body: JSON.stringify({
            relayType: "ntfy_signal",
            topic: topic,
            signalPayload: payload
          })
        });
        console.log("信號經由 GAS 後端中繼廣播完成:", payload.action, "HTTP:", res.status);
        return true;
      } catch (e) {
        console.warn("GAS 信號中繼失敗，嘗試備用直連:", e);
      }
    }

    const signalUrl = `https://ntfy.sh/${topic}`;
    try {
      await fetch(signalUrl, {
        method: "POST",
        body: JSON.stringify(payload)
      });
      console.log("信號直連廣播成功:", payload.action);
      return true;
    } catch (e) {
      console.warn("信號廣播略過錯誤:", e);
      return false;
    }
  }

  // 監聽即時通訊信號 (Server-Sent Events) - 徹底修復 ntfy 內部 message 封裝解析
  startIncomingCallListener() {
    if (this.eventSource) {
      try { this.eventSource.close(); } catch (e) {}
      this.eventSource = null;
    }

    const topic = this.config.signalTopic || "smile-axiao-call-78vince";
    const sseUrl = `https://ntfy.sh/${topic}/sse`;

    try {
      this.eventSource = new EventSource(sseUrl);

      this.eventSource.onopen = () => {
        const isAxiao = this.currentRole === "axiao";
        const statusText = isAxiao
          ? "連線正常：平板自動接聽已就緒（阿笑）"
          : `連線正常：身分 ${this.config.roles[this.currentRole]?.name || "家人"}（隨時可撥打長輩）`;

        if (this.dom.connectionStatus) {
          this.dom.connectionStatus.textContent = statusText;
        }
        if (this.dom.btnSwitchRole) {
          this.dom.btnSwitchRole.title = `${statusText}（點擊切換家庭身分）`;
        }
        if (this.dom.statusDot) {
          this.dom.statusDot.className = "status-dot online";
          this.dom.statusDot.style.backgroundColor = isAxiao ? "#22c55e" : "#2563eb";
        }
      };

      this.eventSource.onmessage = (event) => {
        try {
          const raw = JSON.parse(event.data);
          if (!raw) return;

          // 核心修復：ntfy 的 SSE 事件會將發送的內容包裹在 raw.message 字串中！
          let payload = raw;
          if (raw.message) {
            try {
              payload = typeof raw.message === "string" ? JSON.parse(raw.message) : raw.message;
            } catch (err) {
              console.warn("解析 ntfy payload 略過:", raw.message);
              return;
            }
          }

          if (!payload || !payload.action) return;

          // 1. 接收來電信號 (call) - 晚輩撥打給長輩
          if (payload.action === "call" && (payload.target === "axiao" || payload.target === this.currentRole)) {
            // 通話忙線守護：若長輩正在與他人通話，回覆 busy 信號
            if (this.isCallActive && this.currentRoomName !== payload.roomName) {
              console.log("長輩通話中，回傳忙線信號給撥號者:", payload.callerId);
              this.broadcastSignal({
                action: "busy",
                target: payload.callerId,
                busyWith: this.currentCallPeerName || "家人"
              });
              return;
            }
            this.handleIncomingCall(payload);
          }
          // 2. 接收忙線信號 (busy) -> 晚輩端顯示「長輩通話中」提示
          else if (payload.action === "busy" && payload.target === this.currentRole) {
            this.handleBusyLine(payload);
          }
          // 3. 遠端同步掛斷 (remote_hangup) -> 對方掛斷時，自動同步退出房間回首頁
          else if (payload.action === "remote_hangup") {
            if (this.isCallActive && this.currentRoomName === payload.roomName) {
              console.log("收到遠端掛斷信號，同步結束通話返回首頁");
              this.hangupCall(true);
            }
          }
          // 4. 取消撥號
          else if (payload.action === "cancel") {
            this.handleCancelIncomingCall();
          }
        } catch (err) {}
      };

      this.eventSource.onerror = () => {
        if (this.dom.connectionStatus) {
          this.dom.connectionStatus.textContent = "通道斷線，重新連線中...";
        }
        if (this.dom.btnSwitchRole) {
          this.dom.btnSwitchRole.title = "通道斷線，重新連線中...（點擊切換家庭身分）";
        }
        if (this.dom.statusDot) {
          this.dom.statusDot.className = "status-dot reconnecting";
          this.dom.statusDot.style.backgroundColor = "#eab308";
        }
        setTimeout(() => this.startIncomingCallListener(), 4000);
      };
    } catch (e) {
      console.warn("無法啟動即時信號監聽:", e);
    }
  }

  // 處理對方忙線中提示
  handleBusyLine(payload) {
    this.endCall();
    this.stopRingingSound();

    const busyPeer = payload.busyWith ? `【${payload.busyWith}】` : "其他家人";
    this.dom.busyDesc.textContent = `阿笑媽媽目前正在與 ${busyPeer} 通話中，請稍候再撥！`;
    this.dom.busyOverlay.classList.remove("hidden");
  }

  // 來電觸發 (長輩平板畫面)
  handleIncomingCall(payload) {
    this.wakeUpScreensaver();
    this.closeAlbumModal();

    // 關鍵防呆：若長輩已經在該通話房間中等待，忽略重複呼叫信號
    if (this.currentCallApi && this.currentRoomName === payload.roomName) {
      console.log("長輩已在通話房間中等待，忽略重複呼叫信號");
      return;
    }

    if (this.currentCallApi) {
      try { this.currentCallApi.executeCommand("hangup"); } catch (e) {}
      try { this.currentCallApi.dispose(); } catch (e) {}
      this.currentCallApi = null;
    }

    this.currentIncomingPayload = payload;
    const isAudio = payload.callType === "audio";
    this.pendingIncomingCallType = isAudio ? "audio" : "video";
    this.pendingIncomingAvatarUrl = payload.avatarUrl;

    this.dom.incomingAvatar.src = payload.avatarUrl || `https://api.dicebear.com/7.x/bottts/png?seed=${payload.callerId}&backgroundColor=b6e3f4`;
    this.dom.incomingTitle.textContent = `${isAudio ? "📞" : "📹"} ${payload.callerName} ${isAudio ? "語音" : "視訊"}來電中...`;

    this.dom.incomingOverlay.classList.remove("hidden");
    this.startRingingSound();
    this.requestWakeLock();

    // 倒數自動接聽（預設 5 秒）
    let secondsLeft = this.config.autoAnswerDelaySeconds || 5;
    this.dom.incomingCountdownNum.textContent = secondsLeft;

    if (this.incomingCountdownTimer) clearInterval(this.incomingCountdownTimer);

    this.incomingCountdownTimer = setInterval(() => {
      secondsLeft--;
      this.dom.incomingCountdownNum.textContent = secondsLeft;

      if (secondsLeft <= 0) {
        clearInterval(this.incomingCountdownTimer);
        this.incomingCountdownTimer = null;
        this.answerIncomingCall();
      }
    }, 1000);
  }

  // 接聽來電
  answerIncomingCall() {
    if (this.incomingCountdownTimer) {
      clearInterval(this.incomingCountdownTimer);
      this.incomingCountdownTimer = null;
    }
    this.stopRingingSound();
    this.dom.incomingOverlay.classList.add("hidden");

    if (!this.currentIncomingPayload) return;

    const payload = this.currentIncomingPayload;
    this.currentIncomingPayload = null;

    this.joinConferenceRoom(
      payload.roomName,
      payload.callerName,
      this.pendingIncomingCallType || "video",
      this.pendingIncomingAvatarUrl
    );
  }

  // 拒絕或取消來電
  handleCancelIncomingCall() {
    if (this.incomingCountdownTimer) {
      clearInterval(this.incomingCountdownTimer);
      this.incomingCountdownTimer = null;
    }
    this.stopRingingSound();
    this.dom.incomingOverlay.classList.add("hidden");
    this.currentIncomingPayload = null;
  }

  // 發送信號通知長輩平板來電（統一走 GAS 後端中繼轉發至 ntfy.sh）
  async sendIncomingSignalToSenior(roomName, myRoleData, callType = "video") {
    const myAvatarUrl = myRoleData.avatarUrl || `https://api.dicebear.com/7.x/bottts/png?seed=${myRoleData.id}&backgroundColor=b6e3f4`;

    const payload = {
      action: "call",
      callerId: myRoleData.id,
      callerName: myRoleData.name,
      target: "axiao",
      roomName: roomName,
      callType: callType,
      avatarUrl: myAvatarUrl
    };

    const ok = await this.broadcastSignal(payload);
    if (ok) {
      console.log("已送出即時呼叫信號給長輩平板, 模式:", callType);
    }
  }

  // ==========================================
  // 主畫面渲染（阿笑雙欄格局：左欄相簿/微光模式無文字、右欄大頭貼通話清單；晚輩單一卡片）
  // ==========================================
  renderCurrentRoleView() {
    const roleData = this.config.roles[this.currentRole] || this.config.roles.axiao;

    this.dom.appTitle.textContent = roleData.appTitle;
    if (this.dom.appSubtitle) {
      this.dom.appSubtitle.textContent = roleData.welcomeSubtitle;
    }
    this.dom.currentRoleName.textContent = roleData.name;
    document.title = `${roleData.appTitle} - 微笑視訊`;

    this.dom.contactsGrid.innerHTML = "";

    // 1. 長輩模式（阿笑）：兩欄式格局（左側生活相簿與微光模式，右側家人通話清單）
    if (this.currentRole === "axiao") {
      this.dom.contactsGrid.className = "contacts-grid dashboard-layout";

      const albumContact = roleData.contacts.find((c) => c.type === "album" || c.id === "album") || {
        coverUrl: "./avatars/album-cover.png"
      };
      const screensaverContact = roleData.contacts.find((c) => c.type === "screensaver" || c.id === "screensaver") || {
        coverUrl: "./avatars/screensaver-cover.png"
      };
      const familyContacts = roleData.contacts.filter(
        (c) => c.type !== "album" && c.type !== "screensaver" && c.type !== "blank" && c.id !== "album" && c.id !== "screensaver"
      );

      this.dom.contactsGrid.innerHTML = `
        <div class="two-column-dashboard">
          <!-- 左欄：生活功能（家庭相簿、微光模式，純圓形無文字，防烙印生活伴侶） -->
          <div class="utility-col">
            <button class="utility-card card-album" title="瀏覽家庭相簿" aria-label="家庭相簿">
              <div class="utility-cover-wrapper">
                <img class="utility-cover-img" src="${albumContact.coverUrl || './avatars/album-cover.png'}" alt="家庭相簿">
              </div>
            </button>
            <button class="utility-card card-screensaver" title="進入微光待機時鐘" aria-label="微光模式">
              <div class="utility-cover-wrapper">
                <img class="utility-cover-img" src="${screensaverContact.coverUrl || './avatars/screensaver-cover.png'}" alt="微光模式">
              </div>
            </button>
          </div>

          <!-- 中間細柔分隔線 -->
          <div class="dashboard-divider"></div>

          <!-- 右欄：聯絡人清單（阿禮、阿龍、宜靜、芃君，點選頭像直接撥號） -->
          <div class="contacts-col">
            ${familyContacts.map((c) => `
              <div class="contact-card" data-contact-id="${c.id}" role="button" tabindex="0" title="點擊視訊撥打給 ${c.name}">
                <div class="contact-avatar-wrapper">
                  <img class="contact-avatar" src="${c.avatarUrl}" alt="${c.name}" loading="lazy">
                </div>
                <div class="contact-name">${c.name}</div>
              </div>
            `).join("")}
          </div>
        </div>
      `;

      // 綁定左欄相簿事件
      const btnAlbum = this.dom.contactsGrid.querySelector(".card-album");
      if (btnAlbum) {
        btnAlbum.addEventListener("click", () => {
          if (Date.now() < this.justWokeUpUntil) return;
          this.playTapSound();
          this.openAlbumModal();
        });
      }

      // 綁定左欄微光模式事件
      const btnScreensaver = this.dom.contactsGrid.querySelector(".card-screensaver");
      if (btnScreensaver) {
        btnScreensaver.addEventListener("click", () => {
          if (Date.now() < this.justWokeUpUntil) return;
          this.playTapSound();
          this.enterScreensaver();
        });
      }

      // 綁定右欄聯絡人點擊事件（點選頭像或姓名卡片直接發起視訊通話）
      familyContacts.forEach((contact) => {
        const card = this.dom.contactsGrid.querySelector(`.contact-card[data-contact-id="${contact.id}"]`);
        if (!card) return;

        const handleCall = () => {
          if (Date.now() < this.justWokeUpUntil) return;
          this.playTapSound();
          this.startCall(contact, roleData, "video");
        };

        card.addEventListener("click", handleCall);
        card.addEventListener("keydown", (e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            handleCall();
          }
        });
      });
    } else {
      // 2. 晚輩角色（阿禮、阿龍、宜靜、芃君）：單一聯絡人直覺撥號
      this.dom.contactsGrid.className = "contacts-grid single-contact";
      const contact = roleData.contacts[0] || {
        id: "axiao",
        name: "阿笑媽媽",
        avatarUrl: AVATAR_AXIAO,
        roomName: "smile-axiao-ali"
      };

      const card = document.createElement("div");
      card.className = "contact-card";
      card.setAttribute("role", "button");
      card.setAttribute("tabindex", "0");
      card.setAttribute("title", `點擊視訊撥打給 ${contact.name}`);
      card.innerHTML = `
        <div class="contact-avatar-wrapper">
          <img class="contact-avatar" src="${contact.avatarUrl}" alt="${contact.name}" loading="lazy">
        </div>
        <div class="contact-name">${contact.name}</div>
      `;

      const handleJuniorCall = () => {
        if (Date.now() < this.justWokeUpUntil) return;
        this.playTapSound();
        this.startCall(contact, roleData, "video");
      };

      card.addEventListener("click", handleJuniorCall);
      card.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          handleJuniorCall();
        }
      });

      this.dom.contactsGrid.appendChild(card);
    }

    // 同步更新對應角色的 Manifest 與桌面安裝橫幅顯示狀態
    const manifestLink = document.getElementById("dynamic-manifest");
    if (manifestLink) {
      const juniorRoles = ["ali", "along", "yijing", "pengjun", "achang"];
      manifestLink.href = juniorRoles.includes(this.currentRole)
        ? `manifest-${this.currentRole}.json`
        : "manifest.json";
    }
    this.updatePwaInstallBannerVisibility();
  }

  // ==========================================
  // 發起通話（支援視訊 video 與純語音 audio 模式）
  // ==========================================
  startCall(contact, myRoleData, callType = "video") {
    const roomName = contact.roomName;
    const roomUrl = `https://${this.config.jitsiDomain}/${roomName}`;
    this.currentCallType = callType;

    // 1. 切換至通話主畫面
    this.dom.homeView.classList.add("hidden");
    this.dom.callView.classList.remove("hidden");

    // 2. 顯示撥號等待畫面
    this.dom.connectingAvatar.src = contact.avatarUrl;
    if (callType === "audio") {
      this.dom.connectingName.textContent = `正在語音撥打給 ${contact.name}...`;
      this.dom.connectingTip.textContent = "已開啟麥克風，等待對方接通...";
    } else {
      this.dom.connectingName.textContent = `正在連線 ${contact.name}...`;
      this.dom.connectingTip.textContent = "正在為您開啟視訊鏡頭，請稍候...";
    }

    this.dom.connectingOverlay.classList.remove("hidden");
    this.startRingingSound();

    // 3. 如果晚輩撥打給阿笑媽媽，發送「即時信號」通知長輩平板自動接聽！
    if (contact.id === "axiao" || this.currentRole !== "axiao") {
      this.sendIncomingSignalToSenior(roomName, myRoleData, callType);
    }

    // 4. 發送手機 LINE / Discord Webhook 通知
    this.sendNotification(contact, myRoleData, roomUrl, callType);

    // 5. 啟動 Jitsi 連線
    this.joinConferenceRoom(roomName, contact.name, callType, contact.avatarUrl);
  }

  // 進入 Jitsi 會議房間（全面傳入 avatarURL，並於語音通話時展示專屬頭像畫面）
  joinConferenceRoom(roomName, peerName, callType = "video", peerAvatarUrl = null) {
    this.requestWakeLock();
    this.currentRoomName = roomName;
    this.isCallActive = true;
    this.currentCallPeerName = peerName;
    this.currentCallType = callType;

    // 若有未清理乾淨的舊連線，先通知伺服器離線，杜絕幽靈分身
    if (this.currentCallApi) {
      try { this.currentCallApi.executeCommand("hangup"); } catch (e) {}
      try { this.currentCallApi.dispose(); } catch (e) {}
      this.currentCallApi = null;
    }

    this.dom.jitsiContainer.innerHTML = "";
    this.dom.homeView.classList.add("hidden");
    this.dom.callView.classList.remove("hidden");

    const myRoleData = this.config.roles[this.currentRole] || this.config.roles.axiao;
    const myDisplayName = myRoleData.name || "家庭成員";
    const myAvatarUrl = myRoleData.avatarUrl || `https://api.dicebear.com/7.x/bottts/png?seed=${this.currentRole}&backgroundColor=fef08a`;

    // 取得通話對象的頭像
    if (!peerAvatarUrl) {
      const c = myRoleData.contacts.find((item) => item.name === peerName || item.roomName === roomName);
      if (c && c.avatarUrl) {
        peerAvatarUrl = c.avatarUrl;
      }
    }

    const isAudioOnly = callType === "audio";

    // 核心解決需求 3：語音通話時，顯示專屬大頭貼畫面取代字母圓形圖示！
    if (isAudioOnly) {
      this.dom.audioCallStage.classList.remove("hidden");
      this.dom.audioCallAvatar.src = peerAvatarUrl || myRoleData.avatarUrl;
      this.dom.audioCallPeerName.textContent = peerName;
      this.dom.audioCallStatus.textContent = "📞 語音通話中";
    } else {
      this.dom.audioCallStage.classList.add("hidden");
    }

    const options = {
      roomName: roomName,
      width: "100%",
      height: "100%",
      parentNode: this.dom.jitsiContainer,
      userInfo: {
        displayName: myDisplayName,
        avatarURL: myAvatarUrl
      },
      configOverwrite: {
        prejoinConfig: { enabled: false },
        prejoinPageEnabled: false,
        enableInsecureRoomNameWarning: false,
        requireDisplayName: false,
        startAudioOnly: isAudioOnly,
        startWithVideoMuted: isAudioOnly,
        startWithAudioMuted: false,
        disableDeepLinking: true,
        enableWelcomePage: false,
        enableClosePage: false,
        disableInviteFunctions: true,
        notifications: [],
        // 音量與清晰度最佳化配置
        disableAGC: false, // 啟用 WebRTC 自動增益補償（Automatic Gain Control）放大微弱人聲
        audioQuality: {
          stereo: false,
          opusMaxAverageBitrate: 64000 // 提高 Opus 語音編碼頻寬至 64kbps，對話更厚實宏亮
        },
        p2p: {
          enabled: true // 1對1通話啟用直連 P2P，降低延遲與音質損耗
        }
      },
      interfaceConfigOverwrite: {
        TOOLBAR_BUTTONS: ["microphone", "camera", "hangup"],
        SHOW_JITSI_WATERMARK: false,
        SHOW_WATERMARK_FOR_GUESTS: false,
        DEFAULT_REMOTE_DISPLAY_NAME: peerName
      }
    };

    try {
      this.currentCallApi = new JitsiMeetExternalAPI(this.config.jitsiDomain, options);

      // 通知 Jitsi 設置本地頭像
      try {
        this.currentCallApi.executeCommand("avatarUrl", myAvatarUrl);
      } catch (e) {}

      // 監聽對方進入會議，強制將遠端參與者音量拉至 100% 最大值
      this.currentCallApi.addEventListener("participantJoined", (event) => {
        console.log("對方加入會議，自動強制音量至 100%:", event);
        try {
          if (event && event.id) {
            this.currentCallApi.executeCommand("setParticipantVolume", event.id, 1);
          }
        } catch (e) {}
      });

      this.connectingTimeout = setTimeout(() => {
        this.stopRingingSound();
        this.dom.connectingOverlay.classList.add("hidden");
      }, 3000);

      this.currentCallApi.addEventListener("videoConferenceJoined", () => {
        if (this.connectingTimeout) clearTimeout(this.connectingTimeout);
        this.stopRingingSound();
        this.dom.connectingOverlay.classList.add("hidden");
        try {
          this.currentCallApi.executeCommand("avatarUrl", myAvatarUrl);
          // 若對方已在房間內，遍歷將所有參與者音量拉到 100%
          const participants = this.currentCallApi.getParticipantsInfo();
          if (Array.isArray(participants)) {
            participants.forEach((p) => {
              if (p && p.participantId) {
                this.currentCallApi.executeCommand("setParticipantVolume", p.participantId, 1);
              }
            });
          }
        } catch (e) {}
      });

      // 對方離開房間時，自己也自動退出房間回到首頁
      this.currentCallApi.addEventListener("participantLeft", (event) => {
        console.log("偵測到對方離開房間:", event);
        setTimeout(() => {
          if (this.currentCallApi) {
            try {
              const count = this.currentCallApi.getNumberOfParticipants();
              if (count <= 1) {
                console.log("房間只剩一人，自動同步結束通話回到首頁");
                this.endCall();
              }
            } catch (e) {
              this.endCall();
            }
          }
        }, 500);
      });

      // 伺服器確認已離開房間
      this.currentCallApi.addEventListener("videoConferenceLeft", () => {
        this.endCall();
      });
      this.currentCallApi.addEventListener("readyToClose", () => {
        this.endCall();
      });
    } catch (err) {
      console.error("載入 Jitsi 失敗:", err);
      alert("無法啟動通話，請檢查網路連線。");
      this.endCall();
    }
  }

  // 主動掛斷通話
  hangupCall(isRemote = false) {
    if (this.isCallActive && !isRemote) {
      this.broadcastSignal({
        action: "remote_hangup",
        roomName: this.currentRoomName,
        sender: this.currentRole
      });
    }

    if (this.currentCallApi) {
      try {
        this.currentCallApi.executeCommand("hangup");
      } catch (e) {}
      setTimeout(() => {
        this.endCall();
      }, 300);
    } else {
      this.endCall();
    }
  }

  // 乾淨清空狀態回到主畫面
  endCall() {
    this.isCallActive = false;
    this.currentCallPeerName = null;
    this.currentRoomName = null;
    if (this.connectingTimeout) {
      clearTimeout(this.connectingTimeout);
      this.connectingTimeout = null;
    }
    this.stopRingingSound();
    this.dom.connectingOverlay.classList.add("hidden");
    this.dom.audioCallStage.classList.add("hidden");

    if (this.currentCallApi) {
      try { this.currentCallApi.dispose(); } catch (e) {}
      this.currentCallApi = null;
    }

    this.dom.jitsiContainer.innerHTML = "";
    this.dom.callView.classList.add("hidden");
    this.dom.homeView.classList.remove("hidden");
  }

  // ==========================================
  // 發送手機推播通知（LINE GAS / Discord）
  // ==========================================
  async sendNotification(contact, callerRole, roomUrl, callType = "video") {
    const webhookUrl = contact.webhookUrl || this.config.defaultWebhookUrl;
    if (!webhookUrl) return;

    const callerName = callerRole.name;
    const targetName = contact.name;
    const isAudio = callType === "audio";
    const typeLabel = isAudio ? "語音通話" : "視訊通話";
    const iconLabel = isAudio ? "📞" : "📹";

    // 一鍵直通連結（帶入 callType 與 openExternalBrowser=1 讓 LINE 自動跳轉外部瀏覽器）
    const webJoinUrl = `https://78vince.github.io/smile-video-call/?u=${contact.id}&join=${callerRole.id}&callType=${callType}&openExternalBrowser=1`;
    const directRoomUrl = `https://${this.config.jitsiDomain}/${contact.roomName}`;

    const msg = `📢 **【微笑視訊通知】**\n${iconLabel} **${callerName}** 正在發起 **${typeLabel}**，呼叫 **${targetName}**！\n👉 **點此立即加入：** ${webJoinUrl}\n（直接連線，免按鈕）\n備用連結：${directRoomUrl}`;

    try {
      if (webhookUrl.includes("script.google.com")) {
        await fetch(webhookUrl, {
          method: "POST",
          headers: { "Content-Type": "text/plain" },
          body: JSON.stringify({
            content: `📢【微笑視訊】${iconLabel} ${callerName} 正在發起${typeLabel}呼叫 ${targetName}！\n👉 點此立即加入：${webJoinUrl}`,
            caller: callerName,
            target: targetName,
            targetId: contact.id,
            callType: typeLabel,
            roomUrl: webJoinUrl
          })
        });
      } else {
        await fetch(webhookUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ content: msg })
        });
      }
    } catch (err) {
      console.warn("通知發送略過:", err);
    }

    this.sendBrowserNotification(`${callerName} 正在撥打${typeLabel}`, `通話對象：${targetName}，點擊加入！`, webJoinUrl);
  }

  requestWebNotificationPermission() {
    if ("Notification" in window && Notification.permission === "default") {
      Notification.requestPermission();
    }
  }

  sendBrowserNotification(title, body, url) {
    if ("Notification" in window && Notification.permission === "granted") {
      try {
        const notif = new Notification(title, {
          body: body,
          icon: "icons/icon-192.png"
        });
        notif.onclick = () => {
          window.focus();
          if (url) window.location.href = url;
        };
      } catch (e) {}
    }
  }

  // 螢幕常亮鎖定 (Screen Wake Lock API)
  async requestWakeLock() {
    try {
      if ("wakeLock" in navigator && !this.wakeLock) {
        this.wakeLock = await navigator.wakeLock.request("screen");
        this.wakeLock.addEventListener("release", () => {
          this.wakeLock = null;
        });
        console.log("螢幕常亮鎖定啟用成功");
      }
    } catch (err) {
      console.warn("無法取得螢幕鎖定:", err);
    }
  }

  // PWA Service Worker 註冊
  registerServiceWorker() {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("sw.js")
        .then(() => console.log("Service Worker 註冊成功"))
        .catch((err) => console.warn("SW 註冊失敗:", err));
    }
  }

  // ==========================================
  // 事件綁定 (UI 操作與彈窗)
  // ==========================================
  bindEvents() {
    // 浮動大掛斷按鈕
    this.dom.btnFloatingHangup.addEventListener("click", () => {
      this.playTapSound();
      this.hangupCall();
    });

    // 取消撥號
    this.dom.btnCancelCall.addEventListener("click", () => {
      this.playTapSound();
      this.broadcastSignal({ action: "cancel", caller: this.currentRole });
      this.endCall();
    });

    // 關閉忙線提示
    this.dom.btnCloseBusy.addEventListener("click", () => {
      this.dom.busyOverlay.classList.add("hidden");
    });

    // 接聽來電
    this.dom.btnAnswerCall.addEventListener("click", () => {
      this.playTapSound();
      this.answerIncomingCall();
    });

    // 稍後再聊 (拒絕來電)
    this.dom.btnDeclineCall.addEventListener("click", () => {
      this.playTapSound();
      this.handleCancelIncomingCall();
    });

    // 頂部導航列：一鍵進入微光模式
    if (this.dom.btnHomeScreensaver) {
      this.dom.btnHomeScreensaver.addEventListener("click", (e) => {
        e.stopPropagation();
        this.playTapSound();
        this.enterScreensaver();
      });
    }

    // 強制重新整理（清除快取並載入最新版）
    this.dom.btnForceReload.addEventListener("click", async () => {
      this.playTapSound();
      if ("serviceWorker" in navigator) {
        const registrations = await navigator.serviceWorker.getRegistrations();
        for (const reg of registrations) {
          await reg.unregister();
        }
      }
      if ("caches" in window) {
        const cacheNames = await caches.keys();
        for (const name of cacheNames) {
          await caches.delete(name);
        }
      }
      window.location.reload(true);
    });

    // 身分切換 Modal（防長輩誤觸：需於 2 秒內連續點擊 5 次才開啟切換選單）
    let roleBadgeClicks = 0;
    let roleBadgeTimer = null;
    this.dom.btnSwitchRole.addEventListener("click", () => {
      roleBadgeClicks++;
      clearTimeout(roleBadgeTimer);
      roleBadgeTimer = setTimeout(() => {
        roleBadgeClicks = 0;
      }, 2000);
      if (roleBadgeClicks >= 5) {
        roleBadgeClicks = 0;
        this.playTapSound();
        this.openRoleModal();
      }
    });
    this.dom.btnCloseRoleModal.addEventListener("click", () => {
      this.closeRoleModal();
    });
    this.dom.roleModal.addEventListener("click", (e) => {
      if (e.target === this.dom.roleModal) this.closeRoleModal();
    });

    document.querySelectorAll(".role-select-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const selected = btn.getAttribute("data-role");
        this.switchRole(selected);
      });
    });

    // 隱藏管理後台進入點（連點頂部標題 5 次即可開啟 admin.html 控制台）
    let titleClicks = 0;
    let titleTimer = null;
    if (this.dom.appTitle) {
      this.dom.appTitle.style.cursor = "pointer";
      this.dom.appTitle.addEventListener("click", () => {
        titleClicks++;
        clearTimeout(titleTimer);
        titleTimer = setTimeout(() => { titleClicks = 0; }, 2000);
        if (titleClicks >= 5) {
          window.location.href = "admin.html";
        }
      });
    }

    // 若網址帶有 ?admin=1，顯示管理齒輪按鈕
    if (window.location.search.includes("admin=1")) {
      if (this.dom.btnOpenSettings) {
        this.dom.btnOpenSettings.style.display = "inline-flex";
      }
    }

    // 家屬後台獨立頁面導向
    if (this.dom.btnOpenSettings) {
      this.dom.btnOpenSettings.addEventListener("click", () => {
        window.location.href = "admin.html";
      });
    }
    if (this.dom.btnCloseSettings) {
      this.dom.btnCloseSettings.addEventListener("click", () => {
        this.closeSettingsModal();
      });
    }
    this.dom.settingsModal.addEventListener("click", (e) => {
      if (e.target === this.dom.settingsModal) this.closeSettingsModal();
    });
    this.dom.btnSaveSettings.addEventListener("click", () => {
      this.saveSettingsFromModal();
    });

    // 立即進入微光待機時鐘按鈕
    if (this.dom.btnTriggerScreensaver) {
      this.dom.btnTriggerScreensaver.addEventListener("click", () => {
        this.closeSettingsModal();
        setTimeout(() => this.enterScreensaver(), 300);
      });
    }

    // 設定頁籤切換
    document.querySelectorAll(".settings-tabs .tab-btn").forEach((tabBtn) => {
      tabBtn.addEventListener("click", () => {
        document.querySelectorAll(".settings-tabs .tab-btn").forEach((b) => b.classList.remove("active"));
        document.querySelectorAll(".tab-pane").forEach((p) => p.classList.remove("active"));

        tabBtn.classList.add("active");
        const targetId = tabBtn.getAttribute("data-tab");
        document.getElementById(targetId)?.classList.add("active");
      });
    });

    // 模擬測試長輩來電
    this.dom.btnTestIncoming.addEventListener("click", () => {
      this.closeSettingsModal();
      this.handleIncomingCall({
        action: "call",
        callerId: "ali",
        callerName: "阿禮",
        target: "axiao",
        roomName: "smile-axiao-ali",
        callType: "video",
        avatarUrl: "https://api.dicebear.com/7.x/bottts/png?seed=ali&backgroundColor=b6e3f4"
      });
    });

    // 測試個別通知發送按鈕
    document.querySelectorAll(".btn-test-single").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const target = btn.getAttribute("data-target");
        const input = document.getElementById(`cfg-webhook-${target}`);
        const url = input.value.trim();
        if (!url) {
          alert(`請先貼上 ${target} 的 Webhook / GAS 網址！`);
          return;
        }

        btn.textContent = "發送中...";
        btn.disabled = true;

        try {
          if (url.includes("script.google.com")) {
            const res = await fetch(url, {
              method: "POST",
              headers: { "Content-Type": "text/plain" },
              body: JSON.stringify({
                content: `🔔【微笑視訊測試】發送給【${target}】的 LINE 測試通知！連線完全正常。`
              })
            });
            const data = await res.json().catch(() => null);
            if (data && data.status === "error") {
              alert(`⚠️ LINE 轉發回報：\n${data.message || data.error}\n\n💡 請在家庭 LINE 群組中輸入：@阿笑的視訊機 測試\n讓機器人完成群組綁定！`);
              btn.textContent = "⚠️ 尚未綁定群組";
            } else {
              alert(`✅ 已向 Google Apps Script 發送 LINE 測試通知！請檢查手機 LINE 群組。記得按儲存！`);
              btn.textContent = "✅ 已發送";
            }
          } else {
            const res = await fetch(url, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                content: `🔔【微笑視訊測試】發送給【${target}】的 Discord 測試通知！連線完全正常。`
              })
            });
            if (res.ok) {
              alert(`✅ 成功發送測試通知給 ${target}！請查看 Discord。記得按儲存！`);
              btn.textContent = "✅ 發送成功";
            } else {
              alert("❌ 發送失敗，請確認網址正確");
              btn.textContent = "❌ 失敗";
            }
          }
        } catch (e) {
          alert("❌ 發送失敗: " + e.message);
          btn.textContent = "❌ 失敗";
        }

        setTimeout(() => {
          btn.textContent = `🔔 測試通知`;
          btn.disabled = false;
        }, 3000);
      });
    });

    // 測試聲音
    document.getElementById("btn-test-sound").addEventListener("click", () => {
      this.playTapSound();
    });

    // 喚醒鎖定
    document.getElementById("btn-request-wakelock").addEventListener("click", () => {
      this.requestWakeLock();
      alert("已請求螢幕常亮鎖定！");
    });

    // 恢復原廠預設
    document.getElementById("btn-reset-default").addEventListener("click", () => {
      if (confirm("確定要重設為原廠預設設定嗎？")) {
        localStorage.removeItem("smile_call_config_v8");
        localStorage.removeItem("smile_call_config_v7");
        localStorage.removeItem("smile_call_config_v6");
        localStorage.removeItem("smile_call_config_v4");
        localStorage.removeItem("smile_call_current_role");
        this.config = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
        this.currentRole = "axiao";
        this.renderCurrentRoleView();
        this.closeSettingsModal();
        alert("已重設完成！");
      }
    });
  }

  openRoleModal() {
    this.dom.roleModal.classList.remove("hidden");
  }

  closeRoleModal() {
    this.dom.roleModal.classList.add("hidden");
  }

  // 後台設定開啟與儲存
  openSettingsModal() {
    const axiaoContacts = this.config.roles.axiao.contacts;
    const aliContact = axiaoContacts.find((c) => c.id === "ali");
    const alongContact = axiaoContacts.find((c) => c.id === "along");
    const xiaojunContact = axiaoContacts.find((c) => c.id === "xiaojun");

    document.getElementById("cfg-webhook-ali").value = aliContact?.webhookUrl || this.config.defaultWebhookUrl || "";
    document.getElementById("cfg-webhook-along").value = alongContact?.webhookUrl || this.config.defaultWebhookUrl || "";
    document.getElementById("cfg-webhook-xiaojun").value = xiaojunContact?.webhookUrl || this.config.defaultWebhookUrl || "";
    document.getElementById("cfg-auto-answer-seconds").value = this.config.autoAnswerDelaySeconds || 5;
    document.getElementById("sys-current-role").textContent = this.config.roles[this.currentRole]?.name || "阿笑";

    this.dom.settingsModal.classList.remove("hidden");
  }

  closeSettingsModal() {
    this.dom.settingsModal.classList.add("hidden");
  }

  saveSettingsFromModal() {
    const aliUrl = document.getElementById("cfg-webhook-ali").value.trim();
    const alongUrl = document.getElementById("cfg-webhook-along").value.trim();
    const xiaojunUrl = document.getElementById("cfg-webhook-xiaojun").value.trim();
    const delay = parseInt(document.getElementById("cfg-auto-answer-seconds").value, 10) || 5;

    this.config.autoAnswerDelaySeconds = delay;

    const axiaoContacts = this.config.roles.axiao.contacts;
    const cAli = axiaoContacts.find((c) => c.id === "ali");
    const cAlong = axiaoContacts.find((c) => c.id === "along");
    const cXiaojun = axiaoContacts.find((c) => c.id === "xiaojun");

    if (cAli) cAli.webhookUrl = aliUrl;
    if (cAlong) cAlong.webhookUrl = alongUrl;
    if (cXiaojun) cXiaojun.webhookUrl = xiaojunUrl;

    if (this.config.roles.ali.contacts[0]) this.config.roles.ali.contacts[0].webhookUrl = aliUrl;
    if (this.config.roles.along.contacts[0]) this.config.roles.along.contacts[0].webhookUrl = alongUrl;
    if (this.config.roles.xiaojun.contacts[0]) this.config.roles.xiaojun.contacts[0].webhookUrl = xiaojunUrl;

    this.saveConfig(this.config);
    this.closeSettingsModal();
    alert("✅ 設定已儲存並套用！");
  }
}

// 啟動應用
function bootstrapApp() {
  if (!window.app) {
    window.app = new SmileVideoCallApp();
  }
}

if (document.readyState === "loading") {
  window.addEventListener("DOMContentLoaded", bootstrapApp);
} else {
  bootstrapApp();
}
