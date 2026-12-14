/**
 * js/shared.js
 * 全域共用引擎（window.WaterApp）
 * 負責：模組切換、主動畫迴圈、顯微／中英／POE 全域開關，以及 4 種雜質與燒杯的統一繪圖函式。
 */
(function () {
    const canvas = document.getElementById("simCanvas");
    const ctx = canvas.getContext("2d");

    const dom = {
        canvas,
        ctx,
        canvasWrap: document.getElementById("canvasWrap"),
        microToggle: document.getElementById("microToggle"),
        viewBadge: document.getElementById("viewBadge"),
        langToggle: document.getElementById("langToggle"),
        poeToggle: document.getElementById("poeToggle"),
        statusTable: document.getElementById("statusTable"),
        statusTbody: document.getElementById("statusTbody"),
        statusPanelTitle: document.getElementById("statusPanelTitle"),
        poeHiddenBox: document.getElementById("poeHiddenBox"),
        stageTitle: document.getElementById("stageTitle"),
        moduleControls: document.getElementById("moduleControls"),
        tipBox: document.getElementById("tipBox"),
        navTabs: document.getElementById("navTabs"),
    };

    const globalState = {
        microView: false,
        showEnglish: true,
        poeHidden: false,
        activeModuleId: null,
        clock: 0,
    };

    const modules = {};
    let activeModule = null;
    let lastTimestamp = 0;

    // 數學輔助工具
    const utils = {
        clamp(v, min, max) {
            return Math.max(min, Math.min(max, v));
        },
        lerp(a, b, t) {
            return a + (b - a) * t;
        },
        easeOutQuad(t) {
            const c = utils.clamp(t, 0, 1);
            return 1 - (1 - c) * (1 - c);
        },
        easeInOutQuad(t) {
            const c = utils.clamp(t, 0, 1);
            return c < 0.5 ? 2 * c * c : 1 - Math.pow(-2 * c + 2, 2) / 2;
        },
        smoothstep(t) {
            const c = utils.clamp(t, 0, 1);
            return c * c * (3 - 2 * c);
        },
    };

    // 四種雜質與共用儀器繪製工具（供模組一、二、三一致使用）
    const draw = {
        // 1. 較大的不可溶雜質（深啡色不規則多邊形）
        largeParticle(ctx, x, y, verts, rot, color, microView) {
            ctx.save();
            ctx.translate(x, y);
            ctx.rotate(rot);
            ctx.beginPath();
            verts.forEach((v, idx) => {
                if (idx === 0) ctx.moveTo(v.x, v.y);
                else ctx.lineTo(v.x, v.y);
            });
            ctx.closePath();
            ctx.fillStyle = color;
            ctx.fill();
            ctx.strokeStyle = microView ? "#d6a77a" : "#4a2c12";
            ctx.lineWidth = microView ? 1.1 : 0.8;
            ctx.stroke();
            ctx.restore();
        },

        // 2. 較小的不可溶雜質（淺黃小圓點）
        smallParticle(ctx, x, y, r, microView, isResidual = false) {
            ctx.save();
            ctx.beginPath();
            const radius = microView ? r : r * 0.65;
            ctx.arc(x, y, radius, 0, Math.PI * 2);
            if (microView) {
                ctx.fillStyle = isResidual ? "#fde047" : "#facc15";
            } else {
                ctx.fillStyle = "rgba(176, 134, 62, 0.58)";
            }
            ctx.fill();
            ctx.restore();
        },

        // 3. 可溶雜質（淺藍白閃光菱形，僅微觀模式繪製）
        solubleParticle(ctx, x, y, r, clock, phase) {
            const twinkle = 0.62 + 0.38 * Math.sin(clock * 4 + phase);
            ctx.save();
            ctx.translate(x, y);
            ctx.beginPath();
            ctx.moveTo(0, -r);
            ctx.lineTo(r * 0.78, 0);
            ctx.lineTo(0, r);
            ctx.lineTo(-r * 0.78, 0);
            ctx.closePath();
            ctx.fillStyle = `rgba(186, 230, 253, ${twinkle.toFixed(2)})`;
            ctx.fill();
            ctx.restore();
        },

        // 4. 微生物（螢光綠橢圓 + 擺動鞭毛；預留 dead 狀態給蒸餾法高溫殺菌使用）
        microbe(ctx, x, y, heading, clock, phase, dead = false) {
            ctx.save();
            ctx.translate(x, y);
            ctx.rotate(heading);

            const wag = dead ? 0 : Math.sin(clock * 14 + phase) * 3.5;
            ctx.beginPath();
            ctx.moveTo(-6, 0);
            ctx.quadraticCurveTo(-10, wag, -14, -wag * 0.6);
            ctx.strokeStyle = dead ? "#94a3b8" : "#86efac";
            ctx.lineWidth = 1.5;
            ctx.lineCap = "round";
            ctx.stroke();

            ctx.beginPath();
            ctx.ellipse(0, 0, 6.2, 3.6, 0, 0, Math.PI * 2);
            ctx.fillStyle = dead ? "#64748b" : "#4ade80";
            ctx.fill();
            ctx.strokeStyle = dead ? "#475569" : "#15803d";
            ctx.lineWidth = 1;
            ctx.stroke();

            if (dead) {
                // 高溫殺死標記（小交叉）
                ctx.strokeStyle = "#f87171";
                ctx.lineWidth = 1.4;
                ctx.beginPath();
                ctx.moveTo(-2.5, -2.5);
                ctx.lineTo(2.5, 2.5);
                ctx.moveTo(2.5, -2.5);
                ctx.lineTo(-2.5, 2.5);
                ctx.stroke();
            } else {
                ctx.beginPath();
                ctx.arc(2.5, -0.5, 1.1, 0, Math.PI * 2);
                ctx.fillStyle = "#064e3b";
                ctx.fill();
            }
            ctx.restore();
        },

        // 共用燒杯玻璃外框與刻度（座標原點在燒杯左上角 0,0）
        beakerGlass(ctx, w, h, microView) {
            ctx.beginPath();
            ctx.moveTo(0, 6);
            ctx.lineTo(6, 12);
            ctx.lineTo(6, h - 14);
            ctx.quadraticCurveTo(6, h, 20, h);
            ctx.lineTo(w - 20, h);
            ctx.quadraticCurveTo(w - 6, h, w - 6, h - 14);
            ctx.lineTo(w - 6, 10);
            ctx.lineTo(w + 5, 4); // 右側倒水嘴
            ctx.strokeStyle = microView ? "#94a3b8" : "#475569";
            ctx.lineWidth = 3;
            ctx.lineCap = "round";
            ctx.lineJoin = "round";
            ctx.stroke();

            // 刻度線
            ctx.strokeStyle = microView ? "rgba(148,163,184,0.45)" : "rgba(71,85,105,0.35)";
            ctx.fillStyle = microView ? "rgba(203,213,225,0.75)" : "#64748b";
            ctx.font = "10px sans-serif";
            ctx.lineWidth = 1.2;
            [50, 100, 150, 200].forEach((ml, i) => {
                const ly = h - 36 - i * 38;
                if (ly > 24) {
                    ctx.beginPath();
                    ctx.moveTo(w - 24, ly);
                    ctx.lineTo(w - 12, ly);
                    ctx.stroke();
                    ctx.fillText(ml + "mL", w - 54, ly + 3);
                }
            });

            // 左側玻璃高光
            ctx.fillStyle = microView ? "rgba(255,255,255,0.08)" : "rgba(255,255,255,0.45)";
            ctx.fillRect(14, 18, 8, h - 36);
        },
    };

    // 更新右側提示框
    function setTip(html, variant = "default") {
        const cls =
            variant === "blue"
                ? "tip-box alert-blue"
                : variant === "teal"
                    ? "tip-box alert-teal"
                    : "tip-box";
        if (dom.tipBox.className !== cls) dom.tipBox.className = cls;
        if (dom.tipBox.innerHTML !== html) dom.tipBox.innerHTML = html;
    }

    // 切換顯微透視鏡
    function toggleMicroView() {
        globalState.microView = !globalState.microView;
        dom.microToggle.classList.toggle("active", globalState.microView);
        dom.microToggle.setAttribute("aria-checked", String(globalState.microView));
        dom.canvasWrap.classList.toggle("micro-active", globalState.microView);
        dom.viewBadge.textContent = globalState.microView
            ? "🔬 顯微透視模式（顯示微觀粒子）"
            : "👁️ 肉眼所見模式（宏觀）";
        if (activeModule && activeModule.onGlobalStateChange) {
            activeModule.onGlobalStateChange();
        }
    }

    dom.microToggle.addEventListener("click", toggleMicroView);
    dom.microToggle.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            toggleMicroView();
        }
    });

    // 切換中英對照
    dom.langToggle.addEventListener("click", () => {
        globalState.showEnglish = !globalState.showEnglish;
        document.body.classList.toggle("hide-en", !globalState.showEnglish);
        dom.langToggle.textContent = globalState.showEnglish ? "中英對照：開" : "中英對照：關";
        if (activeModule && activeModule.onGlobalStateChange) {
            activeModule.onGlobalStateChange();
        }
    });

    // 切換 POE 教師隱藏答案模式
    dom.poeToggle.addEventListener("click", () => {
        globalState.poeHidden = !globalState.poeHidden;
        dom.statusTable.style.display = globalState.poeHidden ? "none" : "table";
        dom.poeHiddenBox.style.display = globalState.poeHidden ? "block" : "none";
        dom.poeToggle.textContent = globalState.poeHidden ? "👁️ 顯示答案" : "🙈 隱藏答案（教師提問用）";
    });

    // 註冊模組並自動啟用對應導覽分頁
    function registerModule(mod) {
        modules[mod.id] = mod;
        const tabBtn = dom.navTabs.querySelector(`[data-module="${mod.id}"]`);
        if (tabBtn) {
            tabBtn.disabled = false;
            tabBtn.removeAttribute("title");
            tabBtn.innerHTML = tabBtn.innerHTML.replace("（待加入）", "");
        }
        if (!activeModule) {
            switchModule(mod.id);
        }
    }

    // 切換當前模組
    function switchModule(modId) {
        if (!modules[modId] || globalState.activeModuleId === modId) return;

        if (activeModule && activeModule.unmount) {
            activeModule.unmount();
        }

        activeModule = modules[modId];
        globalState.activeModuleId = modId;

        // 更新分頁按鈕高亮
        dom.navTabs.querySelectorAll(".tab-btn").forEach((btn) => {
            btn.classList.toggle("active", btn.dataset.module === modId);
        });

        dom.stageTitle.innerHTML = `${activeModule.titleZh} <span class="en">${activeModule.titleEn}</span>`;
        dom.statusPanelTitle.textContent = activeModule.statusTitle || "雜質移除檢查表";

        activeModule.mount(dom.moduleControls, dom.statusTbody);
    }

    dom.navTabs.addEventListener("click", (e) => {
        const btn = e.target.closest(".tab-btn");
        if (!btn || btn.disabled) return;
        switchModule(btn.dataset.module);
    });

    // 主動畫迴圈
    function loop(timestamp) {
        if (!lastTimestamp) lastTimestamp = timestamp;
        const dt = Math.min(0.05, (timestamp - lastTimestamp) / 1000);
        lastTimestamp = timestamp;
        globalState.clock += dt;

        const dpr = window.devicePixelRatio || 1;
        const rect = canvas.getBoundingClientRect();
        const targetW = Math.round(rect.width * dpr);
        const targetH = Math.round(rect.height * dpr);
        if (canvas.width !== targetW || canvas.height !== targetH) {
            canvas.width = targetW;
            canvas.height = targetH;
        }

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, rect.width, rect.height);

        if (activeModule) {
            activeModule.update(dt, globalState.clock);
            activeModule.render(ctx, rect.width, rect.height, globalState.clock);
        }

        requestAnimationFrame(loop);
    }

    requestAnimationFrame(loop);

    // 暴露全域介面
    window.WaterApp = {
        state: globalState,
        dom,
        utils,
        draw,
        setTip,
        registerModule,
        switchModule,
    };
})();