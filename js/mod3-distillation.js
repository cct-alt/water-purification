/**
 * js/mod3-distillation.js
 * 模組三：蒸餾法（Distillation）
 */
(function () {
    const { utils, draw, setTip } = window.WaterApp;
    const { clamp, lerp, smoothstep } = utils;

    const LARGE_COUNT = 16;
    const SMALL_COUNT = 26;
    const SOLUBLE_COUNT = 30;
    const MICROBE_COUNT = 12;

    const state = {
        isPlaying: false,
        progress: 0,              // 0 ~ 1（0~0.22 升溫 25->100°C；0.22~0.99 沸騰蒸餾）
        activeModal: "none",      // 'none' | 'condenser' | 'waterflow' | 'granules'
        summaryOpen: false,
        flaskParticles: [],
        boilBubbles: [],
        mainVapour: [],           // 主畫面白色蒸汽（氣體）
        mainWallDrops: [],        // 主畫面撞壁凝結後沿內壁滑落的藍色小水點
        distillateDrops: [],      // 僅由抵達管口的藍色小水點觸發生成的下墜純水珠
        hasDropLanded: false,     // 是否已有第一顆純水珠真正滴入燒杯
        displayDistillateFill: 0, // 燒杯實際顯示液面高度（因果連動）
        wasBoiling: false,
        jacketFlowDots: [],
        // 彈出視窗動畫狀態
        zoomVapour: [],
        zoomWallDrops: [],
        waterFlowClock: 0,        // 冷卻水由空管注入計時器（秒）
        bumpCycle: 0,             // 防漰沸小粒對比週期
        pollutedDrops: [],        // 未加小粒時進入接收燒杯的啡色水點
    };

    let ui = {};
    let keydownHandler = null;

    function getTemperature() {
        if (state.progress <= 0) return 25;
        if (state.progress >= 0.22) return 100;
        return Math.round(lerp(25, 100, smoothstep(state.progress / 0.22)));
    }

    function isBoiling() {
        return state.progress >= 0.22 && state.progress < 0.99;
    }

    // 重置放大冷凝管內的蒸汽與小水點（放慢速度，小水點完全由撞壁觸發）
    function resetCondenserZoomParticles() {
        state.zoomVapour = Array.from({ length: 20 }, (_, i) => ({
            x: 0.02 + (i / 20) * 0.70,
            y: (Math.random() - 0.5) * 0.50,
            targetWall: i % 2 === 0 ? -1 : 1,
            vx: 0.10 + Math.random() * 0.04,
            phase: Math.random() * Math.PI * 2,
            flash: 0,
        }));
        state.zoomWallDrops = [];
    }

    // 重置主畫面蒸汽與凝結水點隊列（確保沸騰初段從瓶口逐步出發，不提早滴水）
    function resetCondensationStream() {
        state.mainVapour = Array.from({ length: 22 }, (_, i) => ({
            t: -(i / 22) * 0.72,
            speed: 0.14 + Math.random() * 0.03,
            targetWall: i % 2 === 0 ? -1 : 1,
            hitAtT: 0.44 + (i % 7) * 0.055,
            phase: Math.random() * Math.PI * 2,
        }));
        state.mainWallDrops = [];
        state.distillateDrops = [];
        state.hasDropLanded = false;
        state.displayDistillateFill = 0;
    }

    // 初始化模擬粒子
    function initSimulation() {
        const fp = [];

        // 1. 較大的不可溶雜質
        for (let i = 0; i < LARGE_COUNT; i++) {
            const sides = 5 + Math.floor(Math.random() * 3);
            const verts = [];
            const baseR = 3.8 + Math.random() * 2.0;
            let maxR = 0;
            for (let s = 0; s < sides; s++) {
                const ang = (s / sides) * Math.PI * 2;
                const r = baseR * (0.74 + Math.random() * 0.38);
                if (r > maxR) maxR = r;
                verts.push({ x: Math.cos(ang) * r, y: Math.sin(ang) * r });
            }
            fp.push({
                type: "large",
                nx: (Math.random() - 0.5) * 1.5,
                ny: 0.58 + Math.random() * 0.36,
                rot: Math.random() * Math.PI * 2,
                boundR: maxR + 1.5,
                verts,
                color: i % 2 === 0 ? "#8b5a2b" : "#70421c",
                phase: Math.random() * Math.PI * 2,
            });
        }

        // 2. 較小的不可溶雜質
        for (let i = 0; i < SMALL_COUNT; i++) {
            fp.push({
                type: "small",
                nx: (Math.random() - 0.5) * 1.65,
                ny: 0.12 + Math.random() * 0.80,
                r: 2.1 + Math.random() * 1.0,
                phase: Math.random() * Math.PI * 2,
            });
        }

        // 3. 可溶雜質（如鹽：沸點遠高於 100°C）
        for (let i = 0; i < SOLUBLE_COUNT; i++) {
            fp.push({
                type: "soluble",
                nx: (Math.random() - 0.5) * 1.65,
                ny: 0.10 + Math.random() * 0.82,
                r: 2.2 + Math.random() * 1.0,
                phase: Math.random() * Math.PI * 2,
            });
        }

        // 4. 微生物（高溫 >= 85°C 殺死）
        for (let i = 0; i < MICROBE_COUNT; i++) {
            const ang = Math.random() * Math.PI * 2;
            const spd = 0.22 + Math.random() * 0.16;
            fp.push({
                type: "microbe",
                nx: (Math.random() - 0.5) * 1.2,
                ny: 0.20 + Math.random() * 0.65,
                vx: Math.cos(ang) * spd,
                vy: Math.sin(ang) * spd,
                heading: ang,
                phase: Math.random() * Math.PI * 2,
            });
        }
        state.flaskParticles = fp;

        // 瓶內平穩沸騰氣泡
        state.boilBubbles = Array.from({ length: 14 }, (_, i) => ({
            offsetX: (Math.random() - 0.5) * 28,
            yFrac: i / 14,
            r: 1.8 + Math.random() * 1.8,
            speed: 0.55 + Math.random() * 0.35,
        }));

        // 外管冷卻水流動箭頭（下入上出）
        state.jacketFlowDots = Array.from({ length: 12 }, (_, i) => ({
            u: i / 12,
            side: i % 2 === 0 ? -1 : 1,
        }));

        state.wasBoiling = false;
        resetCondensationStream();
        resetCondenserZoomParticles();
        state.waterFlowClock = 0;
        state.bumpCycle = 0;
        state.pollutedDrops = [];
    }

    // 更新模擬與彈出視窗動畫
    function update(dt, clock) {
        if (state.isPlaying) {
            state.progress += dt * 0.055; // 約 18 秒從容展示，配合較慢的水點移動速度
            if (state.progress >= 1) {
                state.progress = 1;
                state.isPlaying = false;
            }
            ui.progSlider.value = Math.round(state.progress * 100);
            ui.progDisplay.textContent = Math.round(state.progress * 100) + "%";
            syncControlsUI();
        }

        const temp = getTemperature();
        const boiling = isBoiling();

        // 剛踏入沸騰點時，確保蒸汽從瓶口開始緩緩上升，不會殘留舊水點
        if (boiling && !state.wasBoiling) {
            state.wasBoiling = true;
        } else if (!boiling && state.progress < 0.22) {
            state.wasBoiling = false;
        }

        // 瓶內微生物游動
        const vitality = temp < 65 ? 1 : temp < 85 ? (85 - temp) / 20 : 0;
        for (const p of state.flaskParticles) {
            if (p.type !== "microbe") continue;
            if (vitality > 0.02) {
                p.nx += p.vx * dt * vitality;
                p.ny += p.vy * dt * vitality;
                if (Math.random() < 0.03) {
                    const turn = (Math.random() - 0.5) * 1.1;
                    const c = Math.cos(turn), s = Math.sin(turn);
                    const nvx = p.vx * c - p.vy * s;
                    const nvy = p.vx * s + p.vy * c;
                    p.vx = nvx; p.vy = nvy;
                }
                if (p.nx < -0.72) { p.nx = -0.72; p.vx = Math.abs(p.vx); }
                if (p.nx > 0.72) { p.nx = 0.72; p.vx = -Math.abs(p.vx); }
                if (p.ny < 0.16) { p.ny = 0.16; p.vy = Math.abs(p.vy); }
                if (p.ny > 0.86) { p.ny = 0.86; p.vy = -Math.abs(p.vy); }
                p.heading = Math.atan2(p.vy, p.vx);
            }
        }

        // 主畫面：白色蒸汽緩緩移動 -> 撞壁變藍色小水點 -> 抵達末端才生成下墜純水珠
        const flowRate = state.isPlaying ? 1 : boiling ? 0.55 : 0;
        if (boiling) {
            for (const b of state.boilBubbles) {
                b.yFrac = (b.yFrac + dt * b.speed * Math.max(0.5, flowRate)) % 1;
            }

            for (const v of state.mainVapour) {
                v.t += dt * v.speed * Math.max(0.55, flowRate);
                if (v.t >= v.hitAtT) {
                    const uHit = clamp((v.hitAtT - 0.28) / 0.72, 0.14, 0.86);
                    if (state.mainWallDrops.length < 28) {
                        state.mainWallDrops.push({
                            u: uHit,
                            wall: v.targetWall,
                            dripFrac: 0,
                            size: 2.2 + Math.random() * 0.6,
                            speed: 0.14 + Math.random() * 0.03, // 放慢藍色水點沿內壁滑落速度
                        });
                    }
                    v.t = 0;
                    v.targetWall = Math.random() < 0.5 ? -1 : 1;
                    v.hitAtT = 0.44 + Math.random() * 0.40;
                }
            }

            for (let i = state.mainWallDrops.length - 1; i >= 0; i--) {
                const wd = state.mainWallDrops[i];
                wd.u += dt * wd.speed * Math.max(0.55, flowRate);
                wd.size = Math.min(3.4, wd.size + dt * 0.35);
                if (wd.wall < 0) {
                    wd.dripFrac = Math.min(1, wd.dripFrac + dt * 0.55);
                }
                // 只有藍色水點真正抵達管口 (u >= 1.0) 才觸發一顆水珠從冷凝管滴落！
                if (wd.u >= 1.0) {
                    state.mainWallDrops.splice(i, 1);
                    const hasRecentDrop = state.distillateDrops.some((d) => d.yFrac < 0.24);
                    if (!hasRecentDrop && state.distillateDrops.length < 4) {
                        state.distillateDrops.push({ yFrac: 0 });
                    }
                }
            }
        }

        // 更新已離開管口正在下墜的純水珠（放慢下墜速度）
        for (let i = state.distillateDrops.length - 1; i >= 0; i--) {
            const d = state.distillateDrops[i];
            d.yFrac += dt * 0.62 * (state.isPlaying ? 1 : 0.65);
            if (d.yFrac >= 1.0) {
                state.distillateDrops.splice(i, 1);
                state.hasDropLanded = true;
            }
        }

        // 燒杯液面高度：只有在第一顆水珠真正滴入燒杯後才平滑上升
        const targetFill = state.hasDropLanded
            ? clamp((state.progress - 0.30) / 0.68, 0.04, 1) * 0.72
            : 0;
        state.displayDistillateFill = lerp(state.displayDistillateFill, targetFill, Math.min(1, dt * 3.5));

        // 主畫面外管冷卻水流動箭頭
        for (const dot of state.jacketFlowDots) {
            dot.u = (dot.u + dt * 0.32) % 1;
        }

        // 彈出視窗 1（放大冷凝管）：放慢並由撞壁觸發凝結
        if (state.activeModal === "condenser") {
            for (const v of state.zoomVapour) {
                v.x += dt * v.vx;
                v.y += dt * (v.targetWall * 0.22 + Math.sin(clock * 3.2 + v.phase) * 0.09);

                if (Math.abs(v.y) >= 0.94) {
                    const wallSide = v.y < 0 ? -1 : 1;
                    if (state.zoomWallDrops.length < 28) {
                        state.zoomWallDrops.push({
                            x: clamp(v.x, 0.12, 0.94),
                            wall: wallSide,
                            fallProgress: 0,
                            size: 2.4,
                            speed: 0.042 + Math.random() * 0.018,
                        });
                    }
                    v.x = 0.01 + Math.random() * 0.06;
                    v.y = (Math.random() - 0.5) * 0.45;
                    v.targetWall = Math.random() < 0.5 ? -1 : 1;
                    v.flash = 1.0;
                }
                if (v.flash > 0) v.flash = Math.max(0, v.flash - dt * 2.0);
                if (v.x > 0.98) {
                    v.x = 0.01 + Math.random() * 0.06;
                    v.y = (Math.random() - 0.5) * 0.45;
                    v.targetWall = Math.random() < 0.5 ? -1 : 1;
                }
            }

            for (let i = state.zoomWallDrops.length - 1; i >= 0; i--) {
                const wd = state.zoomWallDrops[i];
                wd.x += dt * wd.speed;
                wd.size = Math.min(4.8, wd.size + dt * 0.38);
                if (wd.wall < 0 && wd.size > 3.4) {
                    wd.fallProgress = Math.min(1, wd.fallProgress + dt * 0.48);
                }
                if (wd.x > 0.99) {
                    state.zoomWallDrops.splice(i, 1);
                }
            }
        }

        // 彈出視窗 2（冷卻水流向對比）：空管注水計時器
        if (state.activeModal === "waterflow") {
            state.waterFlowClock += dt;
        }

        // 彈出視窗 3（防漰沸小粒對比）：漰沸與啡色水點污染蒸餾水
        if (state.activeModal === "granules") {
            const prevCycle = state.bumpCycle;
            state.bumpCycle = (state.bumpCycle + dt * 0.42) % 1;
            if (prevCycle < 0.58 && state.bumpCycle >= 0.58) {
                for (let k = 0; k < 4; k++) {
                    state.pollutedDrops.push({
                        pathT: -k * 0.08,
                        speed: 0.42 + Math.random() * 0.08,
                        r: 2.3 + Math.random() * 0.8,
                        beakerX: (Math.random() - 0.5) * 0.68,
                        beakerY: 0.15 + Math.random() * 0.72,
                    });
                }
                if (state.pollutedDrops.length > 22) {
                    state.pollutedDrops.splice(0, state.pollutedDrops.length - 22);
                }
            }
            for (const pd of state.pollutedDrops) {
                if (pd.pathT < 1.0) {
                    pd.pathT = Math.min(1.0, pd.pathT + dt * pd.speed);
                }
            }
        }

        updateStatusAndTips();
    }

    // 主畫布繪製
    function render(ctx, W, H, clock) {
        const microView = window.WaterApp.state.microView;
        const showEnglish = window.WaterApp.state.showEnglish;
        const temp = getTemperature();
        const boiling = isBoiling();
        const heating = state.progress > 0.01 && state.progress < 0.99;

        const tableY = H * 0.86;
        ctx.fillStyle = microView ? "rgba(0,0,0,0.28)" : "rgba(15,23,42,0.08)";
        ctx.fillRect(0, tableY, W, 3);

        const flaskCx = W * 0.21;
        const flaskR = Math.min(48, W * 0.072);
        const flaskCy = tableY - 118;
        const neckHalfW = 11;
        const neckTopY = flaskCy - flaskR - 64;
        const armStartX = flaskCx + neckHalfW;
        const armStartY = neckTopY + 30;

        const bW = Math.min(112, W * 0.16);
        const bH = 116;
        const beakerCx = W * 0.84;
        const bX = beakerCx - bW / 2;
        const bY = tableY - bH + 4;

        const condTipX = beakerCx - 6;
        const condTipY = bY - 4;
        const dx = condTipX - armStartX;
        const dy = condTipY - armStartY;
        const totalLen = Math.hypot(dx, dy);
        const angle = Math.atan2(dy, dx);

        const boilFrac = clamp((state.progress - 0.22) / 0.76, 0, 1);
        const flaskFill = lerp(0.68, 0.24, boilFrac);
        const distillateFill = state.displayDistillateFill;

        // ---------------------------------------------------------
        // 1. 本生燈與加熱網
        // ---------------------------------------------------------
        const gauzeY = flaskCy + flaskR + 4;
        ctx.save();
        ctx.strokeStyle = microView ? "#64748b" : "#475569";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(flaskCx - 42, gauzeY);
        ctx.lineTo(flaskCx + 42, gauzeY);
        ctx.stroke();

        const burnerTopY = gauzeY + 32;
        ctx.fillStyle = microView ? "#475569" : "#334155";
        ctx.beginPath();
        ctx.roundRect(flaskCx - 24, tableY - 8, 48, 8, [4, 4, 0, 0]);
        ctx.fill();
        ctx.fillStyle = microView ? "#64748b" : "#475569";
        ctx.fillRect(flaskCx - 6, burnerTopY, 12, tableY - 8 - burnerTopY);
        ctx.fillStyle = "#94a3b8";
        ctx.fillRect(flaskCx - 8, tableY - 24, 16, 8);

        if (heating) {
            const flicker = Math.sin(clock * 22) * 2.5;
            const flameH = 30 + flicker;
            ctx.beginPath();
            ctx.moveTo(flaskCx - 9, burnerTopY);
            ctx.quadraticCurveTo(flaskCx - 12, burnerTopY - flameH * 0.55, flaskCx + flicker * 0.3, burnerTopY - flameH);
            ctx.quadraticCurveTo(flaskCx + 12, burnerTopY - flameH * 0.55, flaskCx + 9, burnerTopY);
            ctx.closePath();
            const fg = ctx.createLinearGradient(0, burnerTopY, 0, burnerTopY - flameH);
            fg.addColorStop(0, "rgba(56, 189, 248, 0.92)");
            fg.addColorStop(0.65, "rgba(251, 146, 60, 0.85)");
            fg.addColorStop(1, "rgba(254, 240, 138, 0.55)");
            ctx.fillStyle = fg;
            ctx.fill();

            ctx.beginPath();
            ctx.moveTo(flaskCx - 5, burnerTopY);
            ctx.quadraticCurveTo(flaskCx, burnerTopY - flameH * 0.62, flaskCx + 5, burnerTopY);
            ctx.closePath();
            ctx.fillStyle = "rgba(186, 230, 253, 0.95)";
            ctx.fill();
        }
        ctx.restore();

        // ---------------------------------------------------------
        // 2. 蒸餾瓶、四種雜質、防漰沸小粒與溫度計
        // ---------------------------------------------------------
        const liquidTopY = flaskCy + flaskR - flaskFill * (flaskR * 1.9);

        ctx.save();
        ctx.beginPath();
        ctx.arc(flaskCx, flaskCy, flaskR - 2, 0, Math.PI * 2);
        ctx.clip();

        ctx.beginPath();
        ctx.rect(flaskCx - flaskR, liquidTopY, flaskR * 2, flaskCy + flaskR - liquidTopY + 2);
        if (microView) {
            const g = ctx.createLinearGradient(0, liquidTopY, 0, flaskCy + flaskR);
            g.addColorStop(0, "rgba(56, 189, 248, 0.25)");
            g.addColorStop(1, "rgba(14, 116, 144, 0.42)");
            ctx.fillStyle = g;
        } else {
            const conc = boilFrac;
            const g = ctx.createLinearGradient(0, liquidTopY, 0, flaskCy + flaskR);
            g.addColorStop(0, `rgba(${Math.round(176 - conc * 24)}, ${Math.round(142 - conc * 26)}, ${Math.round(86 - conc * 20)}, ${(0.84 + conc * 0.1).toFixed(2)})`);
            g.addColorStop(1, `rgba(${Math.round(132 - conc * 24)}, ${Math.round(98 - conc * 22)}, ${Math.round(52 - conc * 16)}, 0.95)`);
            ctx.fillStyle = g;
        }
        ctx.fill();

        if (boiling) {
            ctx.strokeStyle = microView ? "rgba(224, 242, 254, 0.78)" : "rgba(255, 255, 255, 0.72)";
            ctx.lineWidth = 1.2;
            for (const b of state.boilBubbles) {
                const bx = flaskCx + b.offsetX + Math.sin(clock * 8 + b.offsetX) * 2;
                const by = lerp(flaskCy + flaskR - 9, liquidTopY + 3, b.yFrac);
                ctx.beginPath();
                ctx.arc(bx, by, b.r, 0, Math.PI * 2);
                ctx.stroke();
            }
        }

        const granOffsets = [-12, -5, 1, 7, 13];
        ctx.fillStyle = microView ? "#cbd5e1" : "#64748b";
        ctx.strokeStyle = "#334155";
        ctx.lineWidth = 1;
        granOffsets.forEach((ox, idx) => {
            const gx = flaskCx + ox;
            const gy = flaskCy + flaskR - 6 - (idx % 2) * 2.5;
            ctx.beginPath();
            ctx.roundRect(gx - 2.6, gy - 2, 5.2, 4, 1.5);
            ctx.fill();
            ctx.stroke();
        });

        const microbeDead = temp >= 85;
        for (const p of state.flaskParticles) {
            if (!microView && (p.type === "soluble" || p.type === "microbe")) continue;
            const boundR = p.type === "large" ? p.boundR : p.type === "microbe" ? 9 : p.r + 1.5;
            const safeMinY = liquidTopY + boundR + 1;
            const safeMaxY = flaskCy + flaskR - 8 - boundR;
            if (safeMinY > safeMaxY) continue;

            const py = lerp(safeMinY, safeMaxY, clamp(p.ny, 0, 1));
            const dyCircle = py - flaskCy;
            const maxRAtY = Math.sqrt(Math.max(0, Math.pow(flaskR - 3 - boundR, 2) - dyCircle * dyCircle));
            if (maxRAtY < 2) continue;

            const wobbleX = boiling ? Math.sin(clock * 6 + p.phase) * 1.4 : 0;
            const px = clamp(flaskCx + p.nx * maxRAtY + wobbleX, flaskCx - maxRAtY, flaskCx + maxRAtY);

            if (p.type === "large") {
                draw.largeParticle(ctx, px, py, p.verts, p.rot, p.color, microView);
            } else if (p.type === "small") {
                draw.smallParticle(ctx, px, py, p.r, microView);
            } else if (p.type === "soluble") {
                draw.solubleParticle(ctx, px, py, p.r, clock, p.phase);
            } else if (p.type === "microbe") {
                ctx.save();
                ctx.translate(px, py);
                ctx.scale(0.76, 0.76);
                draw.microbe(ctx, 0, 0, p.heading, clock, p.phase, microbeDead);
                ctx.restore();
            }
        }

        ctx.beginPath();
        ctx.moveTo(flaskCx - flaskR, liquidTopY + 1);
        ctx.lineTo(flaskCx + flaskR, liquidTopY + 1);
        ctx.strokeStyle = microView ? "rgba(125, 211, 252, 0.8)" : "rgba(255, 255, 255, 0.72)";
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.restore();

        ctx.save();
        ctx.strokeStyle = microView ? "#94a3b8" : "#475569";
        ctx.lineWidth = 2.6;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";

        const neckAngle = Math.asin(neckHalfW / flaskR);
        ctx.beginPath();
        ctx.arc(flaskCx, flaskCy, flaskR, -Math.PI / 2 + neckAngle, Math.PI * 1.5 - neckAngle, false);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(flaskCx - neckHalfW, flaskCy - Math.cos(neckAngle) * flaskR);
        ctx.lineTo(flaskCx - neckHalfW, neckTopY);
        ctx.moveTo(flaskCx + neckHalfW, flaskCy - Math.cos(neckAngle) * flaskR);
        ctx.lineTo(flaskCx + neckHalfW, armStartY + 5);
        ctx.moveTo(flaskCx + neckHalfW, armStartY - 5);
        ctx.lineTo(flaskCx + neckHalfW, neckTopY);
        ctx.stroke();

        ctx.fillStyle = "#64748b";
        ctx.beginPath();
        ctx.roundRect(flaskCx - neckHalfW - 2, neckTopY - 8, neckHalfW * 2 + 4, 14, 3);
        ctx.fill();

        const thermTopY = neckTopY - 58;
        const thermBulbY = armStartY;
        ctx.fillStyle = "#f8fafc";
        ctx.strokeStyle = "#64748b";
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.roundRect(flaskCx - 3, thermTopY, 6, thermBulbY - thermTopY, 3);
        ctx.fill();
        ctx.stroke();

        const mercuryTop = lerp(thermBulbY - 12, thermTopY + 12, (temp - 25) / 75);
        ctx.fillStyle = "#ef4444";
        ctx.fillRect(flaskCx - 1.5, mercuryTop, 3, thermBulbY - mercuryTop);
        ctx.beginPath();
        ctx.arc(flaskCx, thermBulbY, 4.8, 0, Math.PI * 2);
        ctx.fill();

        const badgeX = flaskCx - 74;
        const badgeY = thermTopY + 8;
        ctx.beginPath();
        ctx.roundRect(badgeX, badgeY, 64, 26, 7);
        ctx.fillStyle = temp >= 100 ? "#fee2e2" : "#f1f5f9";
        ctx.fill();
        ctx.strokeStyle = temp >= 100 ? "#ef4444" : "#94a3b8";
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.fillStyle = temp >= 100 ? "#b91c1c" : "#1e293b";
        ctx.font = "700 13px sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(`${temp}°C`, badgeX + 32, badgeY + 18);
        ctx.restore();

        // ---------------------------------------------------------
        // 3. 雙層冷凝管
        // ---------------------------------------------------------
        const jacketStart = totalLen * 0.14;
        const jacketEnd = totalLen * 0.84;
        const jacketLen = jacketEnd - jacketStart;
        const innerR = 7.0;
        const outerR = 18.0;

        ctx.save();
        ctx.translate(armStartX, armStartY);
        ctx.rotate(angle);

        ctx.fillStyle = microView ? "rgba(56, 189, 248, 0.28)" : "rgba(56, 189, 248, 0.36)";
        ctx.beginPath();
        ctx.roundRect(jacketStart, -outerR, jacketLen, outerR * 2, 7);
        ctx.fill();

        ctx.fillStyle = microView ? "#0f172a" : "#f8fafc";
        ctx.fillRect(0, -innerR, totalLen, innerR * 2);

        ctx.fillStyle = microView ? "rgba(186, 230, 253, 0.85)" : "rgba(2, 132, 199, 0.72)";
        for (const dot of state.jacketFlowDots) {
            const ux = lerp(jacketEnd - 8, jacketStart + 8, dot.u);
            const uy = dot.side * ((innerR + outerR) / 2);
            ctx.beginPath();
            ctx.moveTo(ux - 4, uy);
            ctx.lineTo(ux + 2, uy - 2.6);
            ctx.lineTo(ux + 2, uy + 2.6);
            ctx.closePath();
            ctx.fill();
        }

        ctx.strokeStyle = microView ? "#7dd3fc" : "#0284c7";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(jacketStart, -outerR, jacketLen, outerR * 2, 7);
        ctx.stroke();

        const inPortX = jacketEnd - 18;
        ctx.fillStyle = "rgba(56, 189, 248, 0.55)";
        ctx.fillRect(inPortX - 4, outerR, 8, 22);
        ctx.strokeRect(inPortX - 4, outerR, 8, 22);

        const outPortX = jacketStart + 18;
        ctx.fillRect(outPortX - 4, -outerR - 22, 8, 22);
        ctx.strokeRect(outPortX - 4, -outerR - 22, 8, 22);

        ctx.strokeStyle = microView ? "#cbd5e1" : "#475569";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, -innerR);
        ctx.lineTo(totalLen, -innerR);
        ctx.moveTo(0, innerR);
        ctx.lineTo(totalLen, innerR);
        ctx.stroke();

        if (boiling) {
            const mistGrad = ctx.createLinearGradient(0, 0, jacketStart + jacketLen * 0.55, 0);
            mistGrad.addColorStop(0, microView ? "rgba(224, 242, 254, 0.30)" : "rgba(255, 255, 255, 0.60)");
            mistGrad.addColorStop(1, "rgba(255, 255, 255, 0)");
            ctx.fillStyle = mistGrad;
            ctx.fillRect(0, -innerR + 1, jacketStart + jacketLen * 0.55, innerR * 2 - 2);
        }

        ctx.strokeStyle = "rgba(79, 70, 229, 0.78)";
        ctx.lineWidth = 1.6;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.arc(jacketStart + 12, 0, outerR + 7, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.restore();

        // 繪製白色蒸汽（氣體）及撞壁後沿內壁滑落的藍色小水點
        if (boiling) {
            for (const v of state.mainVapour) {
                if (v.t < 0 || v.t > v.hitAtT) continue;
                let vx, vy;
                if (v.t < 0.28) {
                    const u = v.t / 0.28;
                    vx = flaskCx + Math.sin(clock * 5 + v.phase) * 3.5;
                    vy = lerp(liquidTopY - 4, armStartY, u);
                } else {
                    const u = (v.t - 0.28) / 0.72;
                    const reachFrac = clamp((v.t - 0.28) / Math.max(0.08, v.hitAtT - 0.28), 0, 1);
                    const dist = u * totalLen;
                    const perp = lerp(Math.sin(clock * 5 + v.phase) * 2.0, v.targetWall * (innerR - 2.2), reachFrac);
                    vx = armStartX + Math.cos(angle) * dist - Math.sin(angle) * perp;
                    vy = armStartY + Math.sin(angle) * dist + Math.cos(angle) * perp;
                }

                ctx.save();
                ctx.fillStyle = microView ? "rgba(241, 245, 249, 0.92)" : "rgba(255, 255, 255, 0.90)";
                ctx.strokeStyle = microView ? "rgba(148, 163, 184, 0.45)" : "rgba(148, 163, 184, 0.65)";
                ctx.lineWidth = 0.9;
                ctx.beginPath();
                ctx.arc(vx, vy, microView ? 3.1 : 3.5, 0, Math.PI * 2);
                ctx.fill();
                ctx.stroke();
                ctx.restore();
            }

            for (const wd of state.mainWallDrops) {
                const dist = wd.u * totalLen;
                const perp = wd.wall < 0
                    ? lerp(-(innerR - 2.3), innerR - 2.3, wd.dripFrac)
                    : (innerR - 2.3);
                const wx = armStartX + Math.cos(angle) * dist - Math.sin(angle) * perp;
                const wy = armStartY + Math.sin(angle) * dist + Math.cos(angle) * perp;

                ctx.save();
                ctx.fillStyle = microView ? "#38bdf8" : "#0284c7";
                ctx.beginPath();
                ctx.arc(wx, wy, wd.size, 0, Math.PI * 2);
                ctx.fill();
                ctx.restore();
            }
        }

        // ---------------------------------------------------------
        // 4. 右側接收燒杯與「因果觸發」的滴落純水珠
        // ---------------------------------------------------------
        const innerPad = 7;
        const liquidMaxH = bH - 18;
        const liquidH = Math.max(0, liquidMaxH * distillateFill);
        const liquidBTopY = bY + bH - 7 - liquidH;

        // 僅繪製真正由藍色小水點抵達管口後觸發的水珠
        for (const d of state.distillateDrops) {
            const dropY = lerp(condTipY + 4, Math.max(condTipY + 14, liquidBTopY), d.yFrac);
            ctx.save();
            ctx.beginPath();
            ctx.moveTo(condTipX, dropY - 6);
            ctx.quadraticCurveTo(condTipX + 4, dropY + 2, condTipX, dropY + 4.5);
            ctx.quadraticCurveTo(condTipX - 4, dropY + 2, condTipX, dropY - 6);
            ctx.fillStyle = microView ? "#38bdf8" : "rgba(56, 189, 248, 0.92)";
            ctx.fill();
            ctx.restore();
        }

        ctx.save();
        ctx.translate(bX, bY);
        if (liquidH > 1.5) {
            ctx.save();
            ctx.beginPath();
            ctx.roundRect(innerPad, bH - 7 - liquidH, bW - innerPad * 2, liquidH, [2, 2, 10, 10]);
            ctx.clip();

            const g = ctx.createLinearGradient(0, bH - 7 - liquidH, 0, bH - 7);
            if (microView) {
                g.addColorStop(0, "rgba(56, 189, 248, 0.22)");
                g.addColorStop(1, "rgba(14, 165, 233, 0.34)");
            } else {
                g.addColorStop(0, "rgba(186, 230, 253, 0.56)");
                g.addColorStop(1, "rgba(125, 211, 252, 0.72)");
            }
            ctx.fillStyle = g;
            ctx.fillRect(innerPad, bH - 7 - liquidH, bW - innerPad * 2, liquidH);

            if (distillateFill > 0.15) {
                const shimmer = 0.45 + 0.4 * Math.sin(clock * 3.8);
                ctx.strokeStyle = `rgba(255, 255, 255, ${shimmer.toFixed(2)})`;
                ctx.lineWidth = 1.6;
                const sx = bW * 0.35;
                const sy = bH - 7 - liquidH * 0.48;
                ctx.beginPath();
                ctx.moveTo(sx - 5, sy); ctx.lineTo(sx + 5, sy);
                ctx.moveTo(sx, sy - 5); ctx.lineTo(sx, sy + 5);
                ctx.stroke();
            }

            ctx.beginPath();
            ctx.moveTo(innerPad, bH - 6 - liquidH);
            ctx.lineTo(bW - innerPad, bH - 6 - liquidH);
            ctx.strokeStyle = microView ? "rgba(125, 211, 252, 0.85)" : "rgba(255, 255, 255, 0.88)";
            ctx.lineWidth = 2;
            ctx.stroke();
            ctx.restore();
        }
        draw.beakerGlass(ctx, bW, bH, microView);
        ctx.restore();

        // ---------------------------------------------------------
        // 5. 儀器標註與不遮擋圖形的提示牌
        // ---------------------------------------------------------
        ctx.save();
        const labelColor = microView ? "#e2e8f0" : "#1e293b";
        const subColor = microView ? "#94a3b8" : "#64748b";

        ctx.textAlign = "center";
        ctx.font = "700 13px 'PingFang HK', 'Microsoft JhengHei', sans-serif";
        ctx.fillStyle = labelColor;
        ctx.fillText("蒸餾瓶與本生燈", flaskCx, tableY + 21);
        if (showEnglish) {
            ctx.fillStyle = subColor;
            ctx.font = "500 11px sans-serif";
            ctx.fillText("Distillation flask & Bunsen burner", flaskCx, tableY + 37);
        }

        ctx.font = "700 13px 'PingFang HK', 'Microsoft JhengHei', sans-serif";
        ctx.fillStyle = labelColor;
        ctx.fillText(distillateFill > 0.04 ? "蒸餾水（純水）" : "接收燒杯", beakerCx, tableY + 21);
        if (showEnglish) {
            ctx.fillStyle = subColor;
            ctx.font = "500 11px sans-serif";
            ctx.fillText(distillateFill > 0.04 ? "Distillate (Pure water)" : "Receiving beaker", beakerCx, tableY + 37);
        }

        if (microView && distillateFill > 0.06) {
            const bxBadge = beakerCx - 64;
            const byBadge = bY - 46;
            ctx.beginPath();
            ctx.roundRect(bxBadge, byBadge, 128, 26, 8);
            ctx.fillStyle = "rgba(22, 163, 74, 0.9)";
            ctx.fill();
            ctx.fillStyle = "#ffffff";
            ctx.font = "700 12px 'PingFang HK', 'Microsoft JhengHei', sans-serif";
            ctx.textAlign = "center";
            ctx.fillText("✨ 純水（零雜質）", beakerCx, byBadge + 17);
        }

        // 防漰沸小粒標籤
        ctx.textAlign = "right";
        ctx.font = "700 11.5px 'PingFang HK', 'Microsoft JhengHei', sans-serif";
        ctx.fillStyle = labelColor;
        const granTagX = flaskCx - flaskR - 10;
        const granTagY = flaskCy + flaskR - 4;
        if (granTagX > 65) {
            ctx.fillText("防漰沸小粒", granTagX, granTagY);
            if (showEnglish) {
                ctx.fillStyle = subColor;
                ctx.font = "500 10px sans-serif";
                ctx.fillText("Anti-bumping granules", granTagX, granTagY + 13);
            }
            ctx.strokeStyle = microView ? "rgba(148,163,184,0.6)" : "rgba(100,116,139,0.5)";
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.moveTo(granTagX + 4, granTagY - 3);
            ctx.lineTo(flaskCx - 16, granTagY - 2);
            ctx.stroke();
        }

        // 冷卻水方向標籤
        const outPortWx = armStartX + Math.cos(angle) * outPortX - Math.sin(angle) * (-outerR - 26);
        const outPortWy = armStartY + Math.sin(angle) * outPortX + Math.cos(angle) * (-outerR - 26);
        const inPortWx = armStartX + Math.cos(angle) * inPortX - Math.sin(angle) * (outerR + 28);
        const inPortWy = armStartY + Math.sin(angle) * inPortX + Math.cos(angle) * (outerR + 28);

        ctx.textAlign = "left";
        ctx.font = "700 12px 'PingFang HK', 'Microsoft JhengHei', sans-serif";
        ctx.fillStyle = microView ? "#7dd3fc" : "#0369a1";
        ctx.fillText("⬆ 冷卻水（上出）", outPortWx + 6, outPortWy + 2);
        ctx.textAlign = "center";
        ctx.fillText("⬆ 冷卻水（下入）", inPortWx, inPortWy + 14);

        // 冷凝管名稱標籤
        const midCondX = armStartX + Math.cos(angle) * (totalLen * 0.50);
        const midCondY = armStartY + Math.sin(angle) * (totalLen * 0.50);
        ctx.fillStyle = labelColor;
        ctx.font = "700 13px 'PingFang HK', 'Microsoft JhengHei', sans-serif";
        ctx.fillText(showEnglish ? "冷凝管 (Condenser)" : "冷凝管", midCondX + 12, midCondY - 40);

        // 沸騰與凝結物態變化提示牌 + 置於蒸餾瓶右下方空位的「可溶雜質沸點遠高於 100°C」提示牌
        if (boiling) {
            // 1. 沸騰牌
            ctx.beginPath();
            ctx.roundRect(flaskCx + 18, neckTopY - 48, 152, 36, 8);
            ctx.fillStyle = microView ? "rgba(217, 119, 6, 0.9)" : "#fef3c7";
            ctx.fill();
            ctx.strokeStyle = "#f59e0b";
            ctx.lineWidth = 1.2;
            ctx.stroke();
            ctx.fillStyle = microView ? "#ffffff" : "#92400e";
            ctx.font = "700 11.5px 'PingFang HK', 'Microsoft JhengHei', sans-serif";
            ctx.textAlign = "center";
            ctx.fillText("① 沸騰 (100°C)", flaskCx + 94, neckTopY - 32);
            ctx.font = "600 11px 'PingFang HK', 'Microsoft JhengHei', sans-serif";
            ctx.fillText("液態水 ➔ 蒸汽 (氣體)", flaskCx + 94, neckTopY - 17);

            // 2. 凝結牌（置於冷凝管中段正下方，留出底部空位給藍色沸點提示框）
            ctx.beginPath();
            ctx.roundRect(midCondX - 78, midCondY + 34, 156, 36, 8);
            ctx.fillStyle = microView ? "rgba(14, 116, 144, 0.9)" : "#e0f2fe";
            ctx.fill();
            ctx.strokeStyle = "#0ea5e9";
            ctx.lineWidth = 1.2;
            ctx.stroke();
            ctx.fillStyle = microView ? "#ffffff" : "#0369a1";
            ctx.font = "700 11.5px 'PingFang HK', 'Microsoft JhengHei', sans-serif";
            ctx.fillText("② 凝結 (遇冷)", midCondX, midCondY + 50);
            ctx.font = "600 11px 'PingFang HK', 'Microsoft JhengHei', sans-serif";
            ctx.fillText("蒸汽 (氣體) ➔ 純水", midCondX, midCondY + 65);

            // 3. 可溶雜質（如鹽）沸點遠高於 100°C 標示牌（移至蒸餾瓶右下空曠區，完全不遮擋儀器）
            const saltCardW = 194;
            const saltCardH = 44;
            const saltCardX = clamp(flaskCx + flaskR + 22, 12, Math.max(12, bX - saltCardW - 14));
            const saltCardY = tableY - saltCardH - 8;

            ctx.strokeStyle = "#38bdf8";
            ctx.lineWidth = 1.5;
            ctx.setLineDash([4, 3]);
            ctx.beginPath();
            ctx.moveTo(saltCardX, saltCardY + 12);
            ctx.lineTo(flaskCx + flaskR * 0.55, flaskCy + flaskR * 0.35);
            ctx.stroke();
            ctx.setLineDash([]);

            ctx.beginPath();
            ctx.roundRect(saltCardX, saltCardY, saltCardW, saltCardH, 8);
            ctx.fillStyle = microView ? "rgba(15, 23, 42, 0.92)" : "#eff6ff";
            ctx.fill();
            ctx.strokeStyle = "#38bdf8";
            ctx.lineWidth = 1.4;
            ctx.stroke();

            ctx.textAlign = "left";
            ctx.fillStyle = microView ? "#7dd3fc" : "#1d4ed8";
            ctx.font = "700 11px 'PingFang HK', 'Microsoft JhengHei', sans-serif";
            ctx.fillText("💎 可溶雜質（如鹽）沸點遠高於 100°C", saltCardX + 8, saltCardY + 17);
            ctx.fillStyle = microView ? "#e2e8f0" : "#334155";
            ctx.font = "600 10.5px 'PingFang HK', 'Microsoft JhengHei', sans-serif";
            ctx.fillText("不能變成氣體進入冷凝管，留在瓶內", saltCardX + 8, saltCardY + 34);
        }
        ctx.restore();

        // ---------------------------------------------------------
        // 6. 同步繪製目前開啟的彈出視窗畫布
        // ---------------------------------------------------------
        if (state.activeModal === "condenser") {
            renderCondenserZoomModal(clock);
        } else if (state.activeModal === "waterflow") {
            renderWaterFlowModal(clock);
        } else if (state.activeModal === "granules") {
            renderGranulesModal(clock);
        }
    }

    function prepModalCanvas(canvasEl) {
        if (!canvasEl) return null;
        const rect = canvasEl.getBoundingClientRect();
        if (rect.width < 10 || rect.height < 10) return null;
        const dpr = window.devicePixelRatio || 1;
        const tw = Math.round(rect.width * dpr);
        const th = Math.round(rect.height * dpr);
        if (canvasEl.width !== tw || canvasEl.height !== th) {
            canvasEl.width = tw;
            canvasEl.height = th;
        }
        const c = canvasEl.getContext("2d");
        c.setTransform(dpr, 0, 0, dpr, 0, 0);
        c.clearRect(0, 0, rect.width, rect.height);
        return { c, W: rect.width, H: rect.height };
    }

    // 工具：繪製帶動態流動箭嘴的冷卻水延伸水柱（由起點 x1,y1 流向終點 x2,y2）
    function drawWaterColumnWithArrows(c, x1, y1, x2, y2, growFrac, clock) {
        if (growFrac <= 0.02) return;
        const curX2 = lerp(x1, x2, growFrac);
        const curY2 = lerp(y1, y2, growFrac);
        const segLen = Math.hypot(curX2 - x1, curY2 - y1);
        if (segLen < 2) return;
        const ang = Math.atan2(curY2 - y1, curX2 - x1);

        c.save();
        // 藍色水柱本體
        c.strokeStyle = "rgba(14, 165, 233, 0.78)";
        c.lineWidth = 9.5;
        c.lineCap = "round";
        c.beginPath();
        c.moveTo(x1, y1);
        c.lineTo(curX2, curY2);
        c.stroke();

        // 淡色內高光
        c.strokeStyle = "rgba(186, 230, 253, 0.45)";
        c.lineWidth = 3;
        c.beginPath();
        c.moveTo(x1, y1);
        c.lineTo(curX2, curY2);
        c.stroke();

        // 沿流動方向移動的白色小箭嘴
        c.translate(x1, y1);
        c.rotate(ang);
        c.fillStyle = "#ffffff";
        const spacing = 16;
        const offset = (clock * 34) % spacing;
        for (let d = offset + 4; d < segLen - 4; d += spacing) {
            c.beginPath();
            c.moveTo(d + 4, 0);
            c.lineTo(d - 2.5, -3.2);
            c.lineTo(d - 2.5, 3.2);
            c.closePath();
            c.fill();
        }
        c.restore();
    }

    // =========================================================================
    // 彈出視窗 1：放大冷凝管入口（文字標註與水流符號完全分離，零重疊）
    // =========================================================================
    function renderCondenserZoomModal(clock) {
        const info = prepModalCanvas(ui.condenserCanvas);
        if (!info) return;
        const { c, W, H } = info;
        const microView = window.WaterApp.state.microView;

        const bg = c.createLinearGradient(0, 0, 0, H);
        if (microView) {
            bg.addColorStop(0, "#0f172a");
            bg.addColorStop(1, "#1e293b");
        } else {
            bg.addColorStop(0, "#f8fafc");
            bg.addColorStop(1, "#f1f5f9");
        }
        c.fillStyle = bg;
        c.fillRect(0, 0, W, H);

        const crossCx = W * 0.165;
        const crossCy = H * 0.51;
        const crossOuterR = Math.min(68, W * 0.105);
        const crossInnerR = crossOuterR * 0.46;

        c.fillStyle = microView ? "#e0f2fe" : "#0f172a";
        c.font = "700 13px 'PingFang HK', 'Microsoft JhengHei', sans-serif";
        c.textAlign = "center";
        c.fillText("① 橫截面（端面看）", crossCx, 24);

        c.beginPath();
        c.arc(crossCx, crossCy, crossOuterR, 0, Math.PI * 2);
        c.fillStyle = microView ? "rgba(56, 189, 248, 0.48)" : "rgba(56, 189, 248, 0.34)";
        c.fill();
        if (microView) {
            c.strokeStyle = "#f1f5f9";
            c.lineWidth = 4.5;
            c.stroke();
        } else {
            c.strokeStyle = "#475569";
            c.lineWidth = 5.5;
            c.stroke();
            c.strokeStyle = "#ffffff";
            c.lineWidth = 2.5;
            c.stroke();
        }

        c.beginPath();
        c.arc(crossCx, crossCy, crossInnerR, 0, Math.PI * 2);
        c.fillStyle = microView ? "#0f172a" : "#ffffff";
        c.fill();
        if (microView) {
            c.strokeStyle = "#f1f5f9";
            c.lineWidth = 4;
            c.stroke();
        } else {
            c.strokeStyle = "#475569";
            c.lineWidth = 5;
            c.stroke();
            c.strokeStyle = "#ffffff";
            c.lineWidth = 2.2;
            c.stroke();
        }

        for (let i = 0; i < 5; i++) {
            const a = clock * 1.2 + i * 1.25;
            c.beginPath();
            c.arc(crossCx + Math.cos(a) * (crossInnerR * 0.46), crossCy + Math.sin(a) * (crossInnerR * 0.46), 2.5, 0, Math.PI * 2);
            c.fillStyle = microView ? "rgba(241, 245, 249, 0.88)" : "#e2e8f0";
            c.fill();
            if (!microView) {
                c.strokeStyle = "#64748b";
                c.lineWidth = 0.9;
                c.stroke();
            }
        }

        c.font = "700 11px 'PingFang HK', 'Microsoft JhengHei', sans-serif";
        c.fillStyle = microView ? "#f8fafc" : "#1e293b";
        c.fillText(microView ? "外圍：冷管外壁（白色玻璃）" : "外圍：冷管外壁（玻璃）", crossCx, crossCy - crossOuterR - 10);
        c.fillStyle = microView ? "#bae6fd" : "#0369a1";
        c.fillText("夾層：冷卻水", crossCx, crossCy - crossOuterR + 20);
        c.fillStyle = microView ? "#fef08a" : "#b45309";
        c.fillText("中空內管", crossCx, crossCy + 4);
        c.fillStyle = microView ? "#94a3b8" : "#475569";
        c.font = "600 11px 'PingFang HK', 'Microsoft JhengHei', sans-serif";
        c.fillText("玻璃壁完全隔開", crossCx, crossCy + crossOuterR + 20);
        c.fillText("兩邊水不會接觸！", crossCx, crossCy + crossOuterR + 36);

        c.strokeStyle = microView ? "rgba(148, 163, 184, 0.25)" : "rgba(100, 116, 139, 0.28)";
        c.lineWidth = 1;
        c.setLineDash([4, 4]);
        c.beginPath();
        c.moveTo(W * 0.33, 18);
        c.lineTo(W * 0.33, H - 18);
        c.stroke();
        c.setLineDash([]);

        const cutX = W * 0.37;
        const cutW = W * 0.59;
        const cutCy = H * 0.51;
        const outerHalf = 74;
        const innerHalf = 35;
        const wallT = 5;

        c.fillStyle = microView ? "#e0f2fe" : "#0f172a";
        c.font = "700 13px 'PingFang HK', 'Microsoft JhengHei', sans-serif";
        c.textAlign = "center";
        c.fillText("② 冷凝管入口橫切面：蒸汽 (氣體) 遇冷「凝結」過程", cutX + cutW / 2, 24);

        // 藍色冷卻水通道（僅繪製純淨水流箭頭，不放任何文字在通道內）
        const waterTopY = cutCy - outerHalf + wallT;
        const waterBotY = cutCy + innerHalf + wallT;
        const waterH = outerHalf - innerHalf - wallT * 2;
        c.fillStyle = microView ? "rgba(14, 165, 233, 0.44)" : "rgba(56, 189, 248, 0.32)";
        c.fillRect(cutX + 26, waterTopY, cutW - 36, waterH);
        c.fillRect(cutX + 26, waterBotY, cutW - 36, waterH);

        c.fillStyle = microView ? "rgba(186, 230, 253, 0.9)" : "rgba(2, 132, 199, 0.80)";
        const flowShift = (clock * 36) % 64;
        for (let x = cutX + cutW - 22 - flowShift; x > cutX + 34; x -= 64) {
            [waterTopY + waterH / 2, waterBotY + waterH / 2].forEach((ay) => {
                c.beginPath();
                c.moveTo(x - 8, ay);
                c.lineTo(x + 2, ay - 4.5);
                c.lineTo(x + 2, ay + 4.5);
                c.closePath();
                c.fill();
            });
        }

        const glassFill = microView ? "#f1f5f9" : "#e2e8f0";
        const glassStroke = microView ? "#94a3b8" : "#475569";

        // 冷管外壁（玻璃層）
        c.fillStyle = glassFill;
        c.fillRect(cutX + 26, cutCy - outerHalf, cutW - 36, wallT);
        c.fillRect(cutX + 26, cutCy + outerHalf - wallT, cutW - 36, wallT);
        c.fillRect(cutX + 26, cutCy - outerHalf, wallT, outerHalf - innerHalf);
        c.fillRect(cutX + 26, cutCy + innerHalf, wallT, outerHalf - innerHalf);
        c.strokeStyle = glassStroke;
        c.lineWidth = 1.2;
        c.strokeRect(cutX + 26, cutCy - outerHalf, cutW - 36, wallT);
        c.strokeRect(cutX + 26, cutCy + outerHalf - wallT, cutW - 36, wallT);
        c.strokeRect(cutX + 26, cutCy - outerHalf, wallT, outerHalf - innerHalf);
        c.strokeRect(cutX + 26, cutCy + innerHalf, wallT, outerHalf - innerHalf);

        // 內管玻璃壁
        c.fillStyle = glassFill;
        c.fillRect(cutX, cutCy - innerHalf - wallT, cutW, wallT);
        c.fillRect(cutX, cutCy + innerHalf, cutW, wallT);
        c.strokeStyle = glassStroke;
        c.strokeRect(cutX, cutCy - innerHalf - wallT, cutW, wallT);
        c.strokeRect(cutX, cutCy + innerHalf, cutW, wallT);

        // 外管冷卻水文字標註（獨立置於外管上方與下方空白處，附短虛線指向藍色水層，與水流符號完全不重疊）
        const topLabelY = cutCy - outerHalf - 11;
        const botLabelY = cutCy + outerHalf + 21;
        const pointerX = cutX + 44;

        c.strokeStyle = microView ? "#7dd3fc" : "#0284c7";
        c.lineWidth = 1.3;
        c.setLineDash([3, 3]);
        c.beginPath();
        c.moveTo(pointerX, topLabelY + 4);
        c.lineTo(pointerX, waterTopY + waterH * 0.45);
        c.moveTo(pointerX, botLabelY - 12);
        c.lineTo(pointerX, waterBotY + waterH * 0.55);
        c.stroke();
        c.setLineDash([]);

        c.fillStyle = microView ? "#e0f2fe" : "#0369a1";
        c.font = "700 11.5px 'PingFang HK', 'Microsoft JhengHei', sans-serif";
        c.textAlign = "left";
        c.fillText("❄️ 外管：溫度較低的冷卻水（不會進入內管）", cutX + 28, topLabelY);
        c.fillText("❄️ 外管：溫度較低的冷卻水（持續帶走熱量）", cutX + 28, botLabelY);

        c.fillStyle = microView ? "#f8fafc" : "#334155";
        c.font = "700 10.5px 'PingFang HK', 'Microsoft JhengHei', sans-serif";
        c.textAlign = "right";
        c.fillText(microView ? "冷管外壁（白色玻璃）" : "冷管外壁（玻璃）", cutX + cutW - 10, topLabelY);

        c.fillStyle = microView ? "#0b1325" : "#ffffff";
        c.fillRect(cutX, cutCy - innerHalf, cutW, innerHalf * 2);

        c.fillStyle = microView ? "#fde68a" : "#b45309";
        c.font = "700 11.5px 'PingFang HK', 'Microsoft JhengHei', sans-serif";
        c.textAlign = "left";
        c.fillText("蒸汽 (氣體) ➔", cutX + 4, cutCy - 10);
        c.fillStyle = microView ? "#cbd5e1" : "#475569";
        c.font = "500 10.5px 'PingFang HK', 'Microsoft JhengHei', sans-serif";
        c.fillText("由蒸餾瓶進入", cutX + 4, cutCy + 6);

        c.fillStyle = microView ? "#38bdf8" : "#0284c7";
        c.font = "700 11.5px 'PingFang HK', 'Microsoft JhengHei', sans-serif";
        c.textAlign = "right";
        c.fillText("➔ 純水流出", cutX + cutW - 4, cutCy + innerHalf - 10);

        for (const v of state.zoomVapour) {
            const vx = cutX + v.x * cutW;
            const vy = cutCy + v.y * (innerHalf - 4);

            if (v.flash > 0) {
                c.save();
                c.beginPath();
                c.arc(vx, cutCy + v.targetWall * (innerHalf - 3), 9 * (1 - v.flash * 0.4), 0, Math.PI * 2);
                c.strokeStyle = microView
                    ? `rgba(125, 211, 252, ${v.flash.toFixed(2)})`
                    : `rgba(2, 132, 199, ${(v.flash * 0.85).toFixed(2)})`;
                c.lineWidth = 2;
                c.stroke();
                c.restore();
            }

            c.save();
            c.beginPath();
            c.arc(vx, vy, 3.6, 0, Math.PI * 2);
            c.fillStyle = microView ? "rgba(248, 250, 252, 0.92)" : "#f1f5f9";
            c.fill();
            if (!microView) {
                c.strokeStyle = "#64748b";
                c.lineWidth = 1.1;
                c.stroke();
            }
            c.strokeStyle = microView ? "rgba(226, 232, 240, 0.45)" : "rgba(100, 116, 139, 0.45)";
            c.lineWidth = 1.4;
            c.beginPath();
            c.moveTo(vx - 8, vy);
            c.lineTo(vx - 3, vy);
            c.stroke();
            c.restore();
        }

        for (const wd of state.zoomWallDrops) {
            const dxPx = cutX + wd.x * cutW;
            const topY = cutCy - innerHalf + wd.size * 0.78;
            const botY = cutCy + innerHalf - wd.size * 0.78;
            const dyPx = wd.wall < 0 ? lerp(topY, botY, wd.fallProgress) : botY;

            c.save();
            c.beginPath();
            if (wd.wall < 0 && wd.fallProgress > 0.05 && wd.fallProgress < 0.95) {
                c.arc(dxPx, dyPx, wd.size * 0.95, 0, Math.PI * 2);
            } else {
                c.ellipse(dxPx, dyPx, wd.size * 1.25, wd.size * 0.85, 0, 0, Math.PI * 2);
            }
            c.fillStyle = microView ? "rgba(56, 189, 248, 0.94)" : "rgba(2, 132, 199, 0.92)";
            c.fill();
            c.strokeStyle = microView ? "#e0f2fe" : "#bae6fd";
            c.lineWidth = 1;
            c.stroke();
            c.restore();
        }

        c.fillStyle = microView ? "#7dd3fc" : "#0369a1";
        c.font = "700 12px 'PingFang HK', 'Microsoft JhengHei', sans-serif";
        c.textAlign = "center";
        c.fillText("蒸汽 (氣體) 觸碰溫度較低的玻璃內壁 ➔ 凝結成小水點並沿內壁落下", cutX + cutW / 2, H - 14);
    }

    // =========================================================================
    // 彈出視窗 2：並排動態對比「冷卻水流向」
    // =========================================================================
    function renderWaterFlowModal(clock) {
        const info = prepModalCanvas(ui.waterFlowCanvas);
        if (!info) return;
        const { c, W, H } = info;

        c.fillStyle = "#f8fafc";
        c.fillRect(0, 0, W, H);

        const halfW = W / 2;
        const t = state.waterFlowClock;

        function drawOneCondenser(offsetX, isCorrect) {
            c.save();
            c.beginPath();
            c.roundRect(offsetX + 8, 8, halfW - 16, H - 16, 12);
            c.fillStyle = isCorrect ? "#f0fdf4" : "#fef2f2";
            c.fill();
            c.strokeStyle = isCorrect ? "#86efac" : "#fca5a5";
            c.lineWidth = 1.8;
            c.stroke();

            c.fillStyle = isCorrect ? "#15803d" : "#b91c1c";
            c.font = "700 13.5px 'PingFang HK', 'Microsoft JhengHei', sans-serif";
            c.textAlign = "center";
            c.fillText(
                isCorrect ? "✅ 正確：下入上出（注滿冷卻水）" : "❌ 錯誤：上入下出（上方留空空氣）",
                offsetX + halfW / 2,
                29
            );

            const sx = offsetX + 52;
            const sy = 122;
            const len = halfW - 122;
            const ang = 0.21;
            const cosA = Math.cos(ang);
            const sinA = Math.sin(ang);
            const outerR = 20;
            const innerR = 7.0;
            const topPortX = 32;
            const botPortX = len - 32;

            const toWorld = (lx, ly) => ({
                x: sx + lx * cosA - ly * sinA,
                y: sy + lx * sinA + ly * cosA,
            });

            const topPortEnd = toWorld(topPortX, -outerR - 12);
            const botPortEnd = toWorld(botPortX, outerR + 12);
            const topColFar = { x: topPortEnd.x - 10, y: 56 };
            const botColFar = { x: botPortEnd.x + 10, y: botPortEnd.y + 42 };

            let jacketFillProg = 0;
            let wrongSlideProg = 0;
            let topColActive = 0;
            let botColActive = 0;

            if (isCorrect) {
                botColActive = clamp(t / 0.5, 0, 1);
                jacketFillProg = clamp((t - 0.5) / 3.0, 0, 1);
                topColActive = clamp((t - 3.4) / 0.45, 0, 1);
            } else {
                topColActive = clamp(t / 0.5, 0, 1);
                wrongSlideProg = clamp((t - 0.5) / 1.6, 0, 1);
                botColActive = clamp((t - 2.1) / 0.45, 0, 1);
            }

            if (isCorrect) {
                drawWaterColumnWithArrows(c, botColFar.x, botColFar.y, botPortEnd.x, botPortEnd.y, botColActive, clock);
                drawWaterColumnWithArrows(c, topPortEnd.x, topPortEnd.y, topColFar.x, topColFar.y, topColActive, clock);
            } else {
                drawWaterColumnWithArrows(c, topColFar.x, topColFar.y, topPortEnd.x, topPortEnd.y, topColActive, clock);
                drawWaterColumnWithArrows(c, botPortEnd.x, botPortEnd.y, botColFar.x, botColFar.y, botColActive, clock);
            }

            c.save();
            c.translate(sx, sy);
            c.rotate(ang);

            c.save();
            c.beginPath();
            c.roundRect(14, -outerR, len - 28, outerR * 2, 7);
            c.clip();

            c.fillStyle = "rgba(255, 255, 255, 0.94)";
            c.fillRect(14, -outerR, len - 28, outerR * 2);

            if (isCorrect) {
                if (jacketFillProg > 0) {
                    const waterFrontX = lerp(len - 12, 12, jacketFillProg);
                    c.fillStyle = "rgba(14, 165, 233, 0.44)";
                    c.fillRect(waterFrontX, -outerR, len - 12 - waterFrontX, outerR * 2);
                }
            } else {
                const dropDownFrac = clamp((t - 0.45) / 0.25, 0, 1);
                if (dropDownFrac > 0) {
                    c.fillStyle = "rgba(14, 165, 233, 0.48)";
                    c.fillRect(topPortX - 4.5, -outerR, 9, outerR * 2 * dropDownFrac);
                }
                if (wrongSlideProg > 0) {
                    const streamEndX = lerp(topPortX, botPortX + 5, wrongSlideProg);
                    c.fillStyle = "rgba(14, 165, 233, 0.48)";
                    c.fillRect(topPortX - 4, innerR + 2, streamEndX - (topPortX - 4), outerR - innerR - 2);
                }
            }
            c.restore();

            c.strokeStyle = "#0284c7";
            c.lineWidth = 2;
            c.beginPath();
            c.roundRect(14, -outerR, len - 28, outerR * 2, 7);
            c.stroke();

            c.fillStyle = topColActive > 0.1 ? "rgba(56, 189, 248, 0.6)" : "rgba(255, 255, 255, 0.9)";
            c.fillRect(topPortX - 4.5, -outerR - 12, 9, 12);
            c.strokeRect(topPortX - 4.5, -outerR - 12, 9, 12);

            c.fillStyle = botColActive > 0.1 ? "rgba(56, 189, 248, 0.6)" : "rgba(255, 255, 255, 0.9)";
            c.fillRect(botPortX - 4.5, outerR, 9, 12);
            c.strokeRect(botPortX - 4.5, outerR, 9, 12);

            c.fillStyle = "#0369a1";
            const shift = (clock * 40) % 34;
            if (isCorrect && jacketFillProg > 0.18) {
                const minArrowX = lerp(len - 24, 24, jacketFillProg);
                for (let x = len - 24 - shift; x > minArrowX; x -= 34) {
                    [-13.5, 13.5].forEach((y) => {
                        c.beginPath();
                        c.moveTo(x - 5, y);
                        c.lineTo(x + 2, y - 3);
                        c.lineTo(x + 2, y + 3);
                        c.closePath();
                        c.fill();
                    });
                }
            } else if (!isCorrect && wrongSlideProg > 0.15) {
                const maxArrowX = lerp(topPortX + 4, botPortX - 2, wrongSlideProg);
                for (let x = topPortX + 4 + shift; x < maxArrowX; x += 34) {
                    c.beginPath();
                    c.moveTo(x + 5, 14);
                    c.lineTo(x - 2, 11);
                    c.lineTo(x - 2, 17);
                    c.closePath();
                    c.fill();
                }
            }

            c.fillStyle = "#ffffff";
            c.fillRect(0, -innerR, len + 10, innerR * 2);
            c.strokeStyle = "#475569";
            c.lineWidth = 2;
            c.beginPath();
            c.moveTo(0, -innerR); c.lineTo(len + 10, -innerR);
            c.moveTo(0, innerR); c.lineTo(len + 10, innerR);
            c.stroke();

            for (let i = 0; i < 8; i++) {
                const u = ((clock * 0.32 + i / 8) % 1);
                const px = u * (len + 8);
                const condensed = isCorrect ? (jacketFillProg > 0.45 && u > 0.36) : u > 0.88;
                c.fillStyle = condensed ? "#0284c7" : "#94a3b8";
                c.beginPath();
                c.arc(px, condensed ? innerR - 2.4 : Math.sin(clock * 5 + i) * 2.4, condensed ? 2.4 : 2.9, 0, Math.PI * 2);
                c.fill();
            }
            c.restore();

            const endWorld = toWorld(len + 10, 0);
            if (isCorrect) {
                if (jacketFillProg > 0.5) {
                    for (let k = 0; k < 2; k++) {
                        const dropT = (clock * 0.85 + k * 0.5) % 1;
                        c.fillStyle = "#0ea5e9";
                        c.beginPath();
                        c.arc(endWorld.x, endWorld.y + 6 + dropT * 36, 3.3, 0, Math.PI * 2);
                        c.fill();
                    }
                }
            } else {
                const slowDropT = (clock * 0.30) % 1;
                c.fillStyle = "#0ea5e9";
                c.beginPath();
                c.arc(endWorld.x, endWorld.y + 6 + slowDropT * 36, 2.5, 0, Math.PI * 2);
                c.fill();

                for (let s = 0; s < 6; s++) {
                    const st = (clock * 0.55 + s / 6) % 1;
                    c.fillStyle = `rgba(148, 163, 184, ${(0.75 * (1 - st)).toFixed(2)})`;
                    c.beginPath();
                    c.arc(endWorld.x + 8 + st * 28, endWorld.y - st * 24 + Math.sin(clock * 4 + s) * 3, 3.6 + st * 5.5, 0, Math.PI * 2);
                    c.fill();
                }
                c.fillStyle = "#dc2626";
                c.font = "700 10.5px 'PingFang HK', 'Microsoft JhengHei', sans-serif";
                c.textAlign = "right";
                c.fillText("未凝結蒸汽逸散！", offsetX + halfW - 14, endWorld.y - 24);
            }

            c.font = "700 11.5px 'PingFang HK', 'Microsoft JhengHei', sans-serif";
            c.fillStyle = "#0369a1";
            c.textAlign = "left";
            c.fillText(
                isCorrect ? "⬆ 冷卻水（上出）" : "⬇ 冷卻水（上入）",
                topColFar.x + 14,
                66
            );

            c.textAlign = "center";
            c.fillText(
                isCorrect ? "⬆ 冷卻水（下入）" : "⬇ 冷卻水（下出）",
                botColFar.x,
                botColFar.y + 18
            );

            if (!isCorrect) {
                const airTarget = toWorld(len * 0.56, -(innerR + outerR) / 2);
                const airLabelX = airTarget.x + 28;
                const airLabelY = airTarget.y - 34;

                c.strokeStyle = "#dc2626";
                c.lineWidth = 1.3;
                c.setLineDash([3, 3]);
                c.beginPath();
                c.moveTo(airLabelX, airLabelY + 4);
                c.lineTo(airTarget.x, airTarget.y);
                c.stroke();
                c.setLineDash([]);

                c.fillStyle = "#b91c1c";
                c.font = "700 11px 'PingFang HK', 'Microsoft JhengHei', sans-serif";
                c.textAlign = "center";
                c.fillText("空氣（無水）", airLabelX, airLabelY);
            }

            c.fillStyle = isCorrect ? "#166534" : "#991b1b";
            c.font = "600 11.5px 'PingFang HK', 'Microsoft JhengHei', sans-serif";
            c.textAlign = "center";
            c.fillText(
                isCorrect
                    ? (jacketFillProg < 0.98 ? "正在由下而上注滿外管，推走空氣..." : "冷水注滿整條外管，冷卻效果最佳，滴水穩定")
                    : (wrongSlideProg < 0.98 ? "冷水直接沿底向下滑流，上半部困住空氣..." : "冷水直接從底流走，冷卻面積大減，蒸汽未能凝結"),
                offsetX + halfW / 2,
                H - 16
            );
            c.restore();
        }

        drawOneCondenser(0, true);
        drawOneCondenser(halfW, false);
    }

    // =========================================================================
    // 彈出視窗 3：並排動態對比「防漰沸小粒」
    // =========================================================================
    function renderGranulesModal(clock) {
        const info = prepModalCanvas(ui.granulesCanvas);
        if (!info) return;
        const { c, W, H } = info;

        c.fillStyle = "#f8fafc";
        c.fillRect(0, 0, W, H);

        const halfW = W / 2;

        function drawCompleteMiniSetup(offsetX, hasGranules) {
            c.save();
            c.beginPath();
            c.roundRect(offsetX + 8, 8, halfW - 16, H - 16, 12);
            c.fillStyle = hasGranules ? "#f0fdf4" : "#fef2f2";
            c.fill();
            c.strokeStyle = hasGranules ? "#86efac" : "#fca5a5";
            c.lineWidth = 1.8;
            c.stroke();

            c.fillStyle = hasGranules ? "#15803d" : "#b91c1c";
            c.font = "700 13.5px 'PingFang HK', 'Microsoft JhengHei', sans-serif";
            c.textAlign = "center";
            c.fillText(
                hasGranules ? "✅ 已加入防漰沸小粒（沸騰平穩）" : "❌ 未加入防漰沸小粒（泥水濺入蒸餾水）",
                offsetX + halfW / 2,
                30
            );

            let bumpForce = 0;
            if (!hasGranules && state.bumpCycle > 0.52 && state.bumpCycle < 0.86) {
                bumpForce = Math.sin(((state.bumpCycle - 0.52) / 0.34) * Math.PI);
            }

            const shakeX = bumpForce > 0 ? Math.sin(clock * 55) * 2.0 * bumpForce : 0;
            const fCx = offsetX + 76 + shakeX;
            const fCy = 186;
            const fR = 36;
            const neckHalfW = 8;
            const neckTopY = fCy - fR - 42;
            const armY = neckTopY + 18;
            const armStartX = fCx + neckHalfW;

            const bW = 54;
            const bH = 60;
            const bCx = offsetX + halfW - 54;
            const bX = bCx - bW / 2;
            const bY = 176;

            const condEndX = bCx - 4;
            const condEndY = bY - 4;
            const cDx = condEndX - armStartX;
            const cDy = condEndY - armY;
            const cLen = Math.hypot(cDx, cDy);
            const cAng = Math.atan2(cDy, cDx);
            const innerR = 4.8;
            const outerR = 12.0;

            const upX = Math.sin(cAng);
            const upY = -Math.cos(cAng);
            const downX = -Math.sin(cAng);
            const downY = Math.cos(cAng);
            const armHalfV = innerR / Math.cos(cAng);

            // 1. 本生燈火焰
            const flameY = fCy + fR + 20;
            const flick = Math.sin(clock * 20) * 1.8;
            c.fillStyle = "rgba(251, 146, 60, 0.88)";
            c.beginPath();
            c.moveTo(fCx - 8, flameY);
            c.quadraticCurveTo(fCx, flameY - 20 - flick, fCx + 8, flameY);
            c.closePath();
            c.fill();

            // 2. 冷凝管外管冷卻水
            c.save();
            c.translate(armStartX, armY);
            c.rotate(cAng);
            c.fillStyle = "rgba(56, 189, 248, 0.36)";
            c.strokeStyle = "#0284c7";
            c.lineWidth = 1.5;
            c.beginPath();
            c.roundRect(cLen * 0.14, -outerR, cLen * 0.70, outerR * 2, 4);
            c.fill();
            c.stroke();
            c.restore();

            // 3. 統一玻璃內部裁切路徑
            const neckAng = Math.asin(neckHalfW / fR);
            const clipR = innerR - 0.6;
            const clipArmV = clipR / Math.cos(cAng);

            c.save();
            c.beginPath();
            c.arc(fCx, fCy, fR - 1.5, -Math.PI / 2 + neckAng, Math.PI * 1.5 - neckAng, false);
            c.lineTo(fCx - neckHalfW + 1.5, neckTopY + 5);
            c.lineTo(fCx + neckHalfW - 1.5, neckTopY + 5);
            c.lineTo(fCx + neckHalfW - 1.5, armY - clipArmV);
            c.lineTo(condEndX + upX * clipR, condEndY + upY * clipR);
            c.lineTo(condEndX + downX * clipR, condEndY + downY * clipR);
            c.lineTo(fCx + neckHalfW - 1.5, armY + clipArmV);
            c.closePath();
            c.clip();

            c.fillStyle = "#ffffff";
            c.fillRect(offsetX, neckTopY - 10, halfW, 240);

            const liqTop = fCy + 2;
            c.fillStyle = "rgba(176, 140, 84, 0.9)";
            c.fillRect(fCx - fR, liqTop, fR * 2, fR * 2);

            if (hasGranules) {
                c.fillStyle = "#475569";
                [-10, -4, 2, 8].forEach((ox, idx) => {
                    c.beginPath();
                    c.roundRect(fCx + ox - 2, fCy + fR - 7 - (idx % 2) * 1.5, 4.2, 3.2, 1);
                    c.fill();
                });
                c.strokeStyle = "rgba(255, 255, 255, 0.85)";
                c.lineWidth = 1.2;
                for (let i = 0; i < 10; i++) {
                    const bt = (clock * 0.85 + i / 10) % 1;
                    const bx = fCx + ((i % 5) - 2) * 6;
                    const by = lerp(fCy + fR - 8, liqTop + 2, bt);
                    c.beginPath();
                    c.arc(bx, by, 1.8, 0, Math.PI * 2);
                    c.stroke();
                }
                for (let i = 0; i < 6; i++) {
                    const u = (clock * 0.35 + i / 6) % 1;
                    const px = lerp(armStartX, condEndX, u);
                    const py = lerp(armY, condEndY, u);
                    c.fillStyle = u > 0.5 ? "#0284c7" : "#cbd5e1";
                    c.beginPath();
                    c.arc(px, py + (u > 0.5 ? 2 : 0), 2.1, 0, Math.PI * 2);
                    c.fill();
                }
            } else {
                if (bumpForce > 0.05) {
                    c.fillStyle = "rgba(255, 255, 255, 0.78)";
                    const bigR = 4 + bumpForce * 12;
                    const bigY = lerp(fCy + fR - 10, liqTop + 4, (state.bumpCycle - 0.52) / 0.34);
                    c.beginPath();
                    c.arc(fCx, bigY, bigR, 0, Math.PI * 2);
                    c.fill();

                    const splashH = bumpForce * 58;
                    c.fillStyle = "rgba(164, 122, 66, 0.94)";
                    c.beginPath();
                    c.moveTo(fCx - neckHalfW, liqTop + 2);
                    c.quadraticCurveTo(fCx, liqTop - splashH, fCx + neckHalfW, liqTop + 2);
                    c.closePath();
                    c.fill();
                }

                for (const pd of state.pollutedDrops) {
                    if (pd.pathT < 0 || pd.pathT > 0.78) continue;
                    let px, py;
                    if (pd.pathT < 0.24) {
                        const u = pd.pathT / 0.24;
                        px = fCx + u * 4;
                        py = lerp(liqTop - 6, armY, u);
                    } else {
                        const u = (pd.pathT - 0.24) / 0.54;
                        px = lerp(armStartX, condEndX, u);
                        py = lerp(armY, condEndY, u);
                    }
                    c.fillStyle = "#8b5a2b";
                    c.beginPath();
                    c.arc(px, py, pd.r, 0, Math.PI * 2);
                    c.fill();
                }
            }

            c.restore();

            // 4. 繪製完全平行的蒸餾瓶與冷凝管玻璃外框線
            c.strokeStyle = "#475569";
            c.lineWidth = 2;
            c.beginPath();
            c.arc(fCx, fCy, fR, -Math.PI / 2 + neckAng, Math.PI * 1.5 - neckAng, false);
            c.stroke();

            c.beginPath();
            c.moveTo(fCx - neckHalfW, fCy - Math.cos(neckAng) * fR);
            c.lineTo(fCx - neckHalfW, neckTopY);
            c.moveTo(fCx + neckHalfW, neckTopY);
            c.lineTo(fCx + neckHalfW, armY - armHalfV);
            c.lineTo(condEndX + upX * innerR, condEndY + upY * innerR);
            c.moveTo(fCx + neckHalfW, fCy - Math.cos(neckAng) * fR);
            c.lineTo(fCx + neckHalfW, armY + armHalfV);
            c.lineTo(condEndX + downX * innerR, condEndY + downY * innerR);
            c.stroke();

            c.fillStyle = "#64748b";
            c.fillRect(fCx - neckHalfW - 1.5, neckTopY - 4, neckHalfW * 2 + 3, 9);

            // 5. 出口滴水與右側接收燒杯
            const isPolluted = !hasGranules && state.pollutedDrops.some((d) => d.pathT >= 0.98);
            const dropT = (clock * 0.78) % 1;
            const dropY = lerp(condEndY + 2, bY + 22, dropT);
            c.fillStyle = hasGranules ? "#0ea5e9" : (bumpForce > 0.2 ? "#8b5a2b" : "#0ea5e9");
            c.beginPath();
            c.arc(condEndX, dropY, 2.7, 0, Math.PI * 2);
            c.fill();

            if (!hasGranules) {
                for (const pd of state.pollutedDrops) {
                    if (pd.pathT <= 0.78 || pd.pathT >= 1.0) continue;
                    const u = (pd.pathT - 0.78) / 0.22;
                    c.fillStyle = "#8b5a2b";
                    c.beginPath();
                    c.arc(condEndX, lerp(condEndY + 2, bY + 24, u), pd.r, 0, Math.PI * 2);
                    c.fill();
                }
            }

            c.save();
            c.translate(bX, bY);
            const liqH = bH - 22;
            c.beginPath();
            c.roundRect(4, bH - 5 - liqH, bW - 8, liqH, [2, 2, 7, 7]);
            c.fillStyle = isPolluted ? "rgba(186, 152, 102, 0.72)" : "rgba(125, 211, 252, 0.65)";
            c.fill();

            if (!hasGranules) {
                for (const pd of state.pollutedDrops) {
                    if (pd.pathT < 1.0) continue;
                    const bx = bW / 2 + pd.beakerX * (bW / 2 - 7);
                    const by = bH - 5 - liqH + pd.beakerY * (liqH - 6);
                    c.fillStyle = "#7c4a21";
                    c.beginPath();
                    c.arc(bx, by, pd.r, 0, Math.PI * 2);
                    c.fill();
                }
            }
            draw.beakerGlass(c, bW, bH, false);
            c.restore();

            c.font = "700 11px 'PingFang HK', 'Microsoft JhengHei', sans-serif";
            c.textAlign = "center";
            c.fillStyle = isPolluted ? "#b91c1c" : "#0369a1";
            c.fillText(isPolluted ? "蒸餾水被啡色泥水污染！" : "清澈純淨蒸餾水", bCx, bY + bH + 15);

            if (!hasGranules && bumpForce > 0.15) {
                c.fillStyle = "#dc2626";
                c.font = "700 11.5px 'PingFang HK', 'Microsoft JhengHei', sans-serif";
                c.textAlign = "left";
                c.fillText("⚠️ 劇烈漰沸濺入支管！", fCx + 14, neckTopY - 6);
            }

            c.fillStyle = hasGranules ? "#166534" : "#991b1b";
            c.font = "600 11.5px 'PingFang HK', 'Microsoft JhengHei', sans-serif";
            c.textAlign = "center";
            c.fillText(
                hasGranules ? "沸騰平穩安全，只讓純蒸汽 (氣體) 進入冷凝管" : "泥水濺入冷凝管並滴落燒杯，污染純淨的蒸餾水",
                offsetX + halfW / 2,
                H - 18
            );
            c.restore();
        }

        drawCompleteMiniSetup(0, true);
        drawCompleteMiniSetup(halfW, false);
    }

    // 更新右側雜質檢查表與右上角實驗引導
    function updateStatusAndTips() {
        const p = state.progress;
        const temp = getTemperature();
        const microView = window.WaterApp.state.microView;

        if (p < 0.04) {
            ui.stLarge.innerHTML = '<span class="pill pill-wait">尚未加熱</span>';
            ui.stSmall.innerHTML = '<span class="pill pill-wait">尚未加熱</span>';
            ui.stSoluble.innerHTML = '<span class="pill pill-wait">尚未加熱</span>';
            ui.stMicrobe.innerHTML = '<span class="pill pill-wait">尚未加熱</span>';
        } else if (p < 0.22) {
            ui.stLarge.innerHTML = '<span class="pill pill-wait">⏳ 加熱中（留在瓶內）</span>';
            ui.stSmall.innerHTML = '<span class="pill pill-wait">⏳ 加熱中（留在瓶內）</span>';
            ui.stSoluble.innerHTML = '<span class="pill pill-wait">⏳ 沸點遠高於100°C</span>';
            ui.stMicrobe.innerHTML =
                temp >= 85
                    ? '<span class="pill pill-yes">✓ 高溫殺死並留在瓶內</span>'
                    : '<span class="pill pill-wait">🌡️ 升溫中（將被殺死）</span>';
        } else {
            ui.stLarge.innerHTML = '<span class="pill pill-yes">✓ 已移除（留在瓶內）</span>';
            ui.stSmall.innerHTML = '<span class="pill pill-yes">✓ 已移除（留在瓶內）</span>';
            ui.stSoluble.innerHTML = '<span class="pill pill-yes">✓ 留在瓶內（沸點遠高於100°C）</span>';
            ui.stMicrobe.innerHTML = '<span class="pill pill-yes">✓ 高溫殺死並留在瓶內</span>';
        }

        if (p < 0.04) {
            setTip(
                "<strong>💡 蒸餾法實驗引導</strong>" +
                "先按<strong>「🔥 點燃本生燈」</strong>觀看標準正確示範；亦可點擊下方按鈕放大觀察<strong>冷凝管凝結</strong>，或對比<strong>冷卻水流向</strong>與<strong>防漰沸小粒</strong>的作用！"
            );
        } else if (p < 0.22) {
            setTip(
                `<strong>🌡️ 正在加熱升溫（目前 ${temp}°C）</strong>` +
                "留意溫度計讀數不斷上升；開啟<strong>「🔬 顯微透視鏡」</strong>，觀察水中微生物接近高溫時會停止游動並被殺死！",
                "blue"
            );
        } else if (p < 0.96) {
            setTip(
                "<strong>💨 達 100°C 沸點：沸騰 ➔ 凝結</strong>" +
                "水沸騰變成<strong>蒸汽 (氣體)</strong> 進入冷凝管並遇冷凝結成小水點落下；<strong>可溶雜質（如鹽）的沸點遠高於 100°C</strong>，不能變成氣體，因此全部留在蒸餾瓶內。",
                "blue"
            );
        } else if (microView) {
            setTip(
                "<strong>🏆 蒸餾完成！對比左瓶與右杯</strong>" +
                "在顯微透視鏡下，右側蒸餾水<strong>完全不含任何雜質與微生物</strong>（純水，可直接飲用），與模組二的濾液截然不同！可展開下方「三種淨化方法總結對照表」作溫習。",
                "teal"
            );
        } else {
            setTip(
                "<strong>✅ 蒸餾完成！</strong>" +
                "蒸餾瓶保留少量濃縮泥水（避免燒乾破裂），右杯收集到清澈的蒸餾水。建議開啟<strong>「🔬 顯微透視鏡」</strong>確認它與模組二的「清澈濾液」有甚麼分別！",
                "teal"
            );
        }
    }

    function syncControlsUI() {
        const temp = getTemperature();
        ui.tempBadge.textContent =
            temp >= 100 ? "🌡️ 溫度：100°C（沸騰中）" : `🌡️ 溫度：${temp}°C`;
        ui.tempBadge.className = temp >= 100 ? "phase-chip phase-hot" : "phase-chip phase-alum";

        ui.playBtn.innerHTML = state.isPlaying
            ? '⏸ 暫停加熱 <span class="en">Pause</span>'
            : state.progress >= 1
                ? '🔁 重新播放 <span class="en">Replay</span>'
                : '🔥 點燃本生燈 <span class="en">Heat</span>';

        ui.summaryBtn.innerHTML = state.summaryOpen
            ? '📊 收合三種淨化法總結表 <span class="en">Hide</span>'
            : '📊 三種淨化法總結對照表 <span class="en">Summary</span>';
        ui.summaryBtn.classList.toggle("pulse-highlight", state.progress >= 0.96 && !state.summaryOpen);
    }

    function openModal(modalType) {
        state.activeModal = modalType;
        if (modalType === "condenser") {
            resetCondenserZoomParticles();
        } else if (modalType === "waterflow") {
            state.waterFlowClock = 0;
        } else if (modalType === "granules") {
            state.bumpCycle = 0;
            state.pollutedDrops = [];
        }
        ui.modalCondenser.classList.toggle("open", modalType === "condenser");
        ui.modalWaterFlow.classList.toggle("open", modalType === "waterflow");
        ui.modalGranules.classList.toggle("open", modalType === "granules");
    }

    function closeAllModals() {
        openModal("none");
    }

    function mount(controlsEl, statusTbodyEl) {
        controlsEl.innerHTML = `
      <div class="slider-block">
        <div class="slider-header">
          <div class="slider-label">
            🔥 蒸餾進度：<span id="m3ProgDisplay" class="time-value">0%</span>
          </div>
          <span id="m3TempBadge" class="phase-chip phase-alum">🌡️ 溫度：25°C</span>
        </div>
        <input id="m3ProgSlider" type="range" min="0" max="100" step="1" value="0" />
      </div>

      <div class="btn-group">
        <button id="m3PlayBtn" class="btn btn-primary">🔥 點燃本生燈 <span class="en">Heat</span></button>
        <button id="m3CondenserBtn" class="btn btn-paper">🔍 放大冷凝管（結構與凝結）</button>
        <button id="m3ResetBtn" class="btn btn-reset">↺ 重置 <span class="en">Reset</span></button>
      </div>

      <div class="btn-group sub-btn-group">
        <button id="m3WaterFlowBtn" class="btn btn-alum">💧 對比：冷卻水流向</button>
        <button id="m3GranulesBtn" class="btn btn-decant">🫧 對比：防漰沸小粒</button>
        <button id="m3SummaryBtn" class="btn btn-summary">📊 三種淨化法總結對照表 <span class="en">Summary</span></button>
      </div>

      <!-- 可展開：三種淨化方法總結對照表 -->
      <div id="m3SummaryCard" class="summary-card" style="display: none;">
        <div class="summary-title">
          📊 中一科學《水的淨化》三種方法總結對照表 <span class="en">Comparison Summary</span>
        </div>
        <div class="summary-table-wrap">
          <table class="summary-table">
            <thead>
              <tr>
                <th>淨化方法</th>
                <th>較大的<br/>不可溶雜質</th>
                <th>較小的<br/>不可溶雜質</th>
                <th>可溶雜質<br/><small>(如鹽)</small></th>
                <th>微生物<br/><small>(如細菌)</small></th>
                <th>處理後可否<br/>直接飲用？</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td><strong>1. 沉積法</strong><br/><span class="en">Sedimentation</span></td>
                <td><span class="pill pill-yes">✓ 移除</span></td>
                <td><span class="pill pill-no">✗ 不能</span><br/><small class="muted-note">加明礬除大部分</small></td>
                <td><span class="pill pill-no">✗ 不能</span></td>
                <td><span class="pill pill-no">✗ 不能</span></td>
                <td><span class="pill pill-no">❌ 不可</span></td>
              </tr>
              <tr>
                <td><strong>2. 過濾法</strong><br/><span class="en">Filtration</span></td>
                <td><span class="pill pill-yes">✓ 移除</span></td>
                <td><span class="pill pill-yes">✓ 移除</span></td>
                <td><span class="pill pill-no">✗ 不能</span></td>
                <td><span class="pill pill-no">✗ 不能</span></td>
                <td><span class="pill pill-no">❌ 不可</span><br/><small class="muted-note">雖清澈但含菌</small></td>
              </tr>
              <tr class="highlight-row">
                <td><strong>3. 蒸餾法</strong><br/><span class="en">Distillation</span></td>
                <td><span class="pill pill-yes">✓ 移除</span></td>
                <td><span class="pill pill-yes">✓ 移除</span></td>
                <td><span class="pill pill-yes">✓ 移除</span><br/><small class="muted-note">沸點遠高於100°C</small></td>
                <td><span class="pill pill-yes">✓ 殺死並移除</span></td>
                <td><span class="pill pill-yes">✅ 可以</span><br/><small class="muted-note">純淨蒸餾水</small></td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <!-- 彈出視窗 1：放大冷凝管入口與凝結動畫 -->
      <div id="m3ModalCondenser" class="modal-backdrop" role="dialog" aria-modal="true">
        <div class="modal-dialog modal-wide">
          <div class="modal-header">
            <h3>🔍 放大冷凝管：雙層中空結構與「凝結」過程</h3>
            <button type="button" class="modal-close" data-close-modal>✕</button>
          </div>
          <div class="modal-body">
            <div class="modal-canvas-wrap">
              <canvas id="m3CondenserCanvas" class="modal-canvas"></canvas>
            </div>
            <div class="modal-note">
              <strong>💡 破除常見誤解：蒸餾水會碰到冷卻水嗎？</strong>
              <strong>絕對不會！</strong>冷凝管是雙層中空玻璃管：冷卻水密封在冷管外壁與內管壁之間，內管是中空通道，兩者被玻璃壁完全隔開。
              當熱的<strong>蒸汽 (氣體)</strong> 進入內管並接觸到<strong>溫度較低的</strong>玻璃內壁時，會遇冷<strong>凝結</strong>變成小水點，再沿內壁落下匯聚成純淨的蒸餾水。
            </div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-primary" data-close-modal>明白了，返回實驗</button>
          </div>
        </div>
      </div>

      <!-- 彈出視窗 2：對比冷卻水流向 -->
      <div id="m3ModalWaterFlow" class="modal-backdrop" role="dialog" aria-modal="true">
        <div class="modal-dialog modal-wide">
          <div class="modal-header">
            <h3>💧 實驗考點對比：為甚麼冷卻水必須「下入上出」？</h3>
            <button type="button" class="modal-close" data-close-modal>✕</button>
          </div>
          <div class="modal-body">
            <div class="modal-canvas-wrap">
              <canvas id="m3WaterFlowCanvas" class="modal-canvas"></canvas>
            </div>
            <div class="modal-note">
              <strong>💡 考試重點：</strong>
              冷卻水必須從<strong>下方進入、上方流出</strong>，才能在注入時由下而上推走空氣，確保冷卻水<strong>完全注滿整個冷凝管外管</strong>，提供最佳冷卻效果。若接成「上入下出」，水會因重力沿底部直接流走，上半部留空充滿空氣，導致冷卻欠佳、大量蒸汽 (氣體) 無法凝結。
            </div>
          </div>
          <div class="modal-footer modal-footer-split">
            <button type="button" id="m3ReplayWaterFlowBtn" class="btn btn-alum">↻ 重播空管注水過程</button>
            <button type="button" class="btn btn-primary" data-close-modal>明白了，返回實驗</button>
          </div>
        </div>
      </div>

      <!-- 彈出視窗 3：對比防漰沸小粒 -->
      <div id="m3ModalGranules" class="modal-backdrop" role="dialog" aria-modal="true">
        <div class="modal-dialog modal-wide">
          <div class="modal-header">
            <h3>🫧 實驗考點對比：為甚麼要加入「防漰沸小粒」？</h3>
            <button type="button" class="modal-close" data-close-modal>✕</button>
          </div>
          <div class="modal-body">
            <div class="modal-canvas-wrap">
              <canvas id="m3GranulesCanvas" class="modal-canvas"></canvas>
            </div>
            <div class="modal-note">
              <strong>💡 考試重點：</strong>
              在蒸餾瓶內加入數粒<strong>防漰沸小粒（Anti-bumping granules）</strong>，能使沸騰過程保持<strong>平穩（ensure smooth boiling）</strong>。若沒有加入，液體容易突然劇烈漰沸，令含雜質的泥水濺起並衝入冷凝管滴進燒杯，污染純淨的蒸餾水。
            </div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-primary" data-close-modal>明白了，返回實驗</button>
          </div>
        </div>
      </div>
    `;

        statusTbodyEl.innerHTML = `
      <tr><td>較大的不可溶雜質</td><td id="m3StLarge"></td></tr>
      <tr><td>較小的不可溶雜質</td><td id="m3StSmall"></td></tr>
      <tr><td>可溶雜質</td><td id="m3StSoluble"></td></tr>
      <tr><td>微生物</td><td id="m3StMicrobe"></td></tr>
    `;

        ui = {
            progDisplay: document.getElementById("m3ProgDisplay"),
            progSlider: document.getElementById("m3ProgSlider"),
            tempBadge: document.getElementById("m3TempBadge"),
            playBtn: document.getElementById("m3PlayBtn"),
            condenserBtn: document.getElementById("m3CondenserBtn"),
            waterFlowBtn: document.getElementById("m3WaterFlowBtn"),
            granulesBtn: document.getElementById("m3GranulesBtn"),
            summaryBtn: document.getElementById("m3SummaryBtn"),
            summaryCard: document.getElementById("m3SummaryCard"),
            resetBtn: document.getElementById("m3ResetBtn"),
            replayWaterFlowBtn: document.getElementById("m3ReplayWaterFlowBtn"),
            modalCondenser: document.getElementById("m3ModalCondenser"),
            modalWaterFlow: document.getElementById("m3ModalWaterFlow"),
            modalGranules: document.getElementById("m3ModalGranules"),
            condenserCanvas: document.getElementById("m3CondenserCanvas"),
            waterFlowCanvas: document.getElementById("m3WaterFlowCanvas"),
            granulesCanvas: document.getElementById("m3GranulesCanvas"),
            stLarge: document.getElementById("m3StLarge"),
            stSmall: document.getElementById("m3StSmall"),
            stSoluble: document.getElementById("m3StSoluble"),
            stMicrobe: document.getElementById("m3StMicrobe"),
        };

        ui.playBtn.addEventListener("click", () => {
            if (state.progress >= 1) {
                state.progress = 0;
                ui.progSlider.value = "0";
                ui.progDisplay.textContent = "0%";
                initSimulation();
            }
            state.isPlaying = !state.isPlaying;
            syncControlsUI();
        });

        ui.progSlider.addEventListener("input", () => {
            const prev = state.progress;
            state.progress = parseInt(ui.progSlider.value, 10) / 100;
            ui.progDisplay.textContent = Math.round(state.progress * 100) + "%";

            if (state.progress < 0.22) {
                resetCondensationStream();
            } else if (prev < 0.30 && state.progress >= 0.36) {
                state.mainWallDrops = Array.from({ length: 10 }, (_, i) => ({
                    u: 0.20 + (i / 10) * 0.78,
                    wall: i % 2 === 0 ? -1 : 1,
                    dripFrac: i % 2 === 0 ? 0.5 : 0,
                    size: 2.6,
                    speed: 0.14,
                }));
                state.hasDropLanded = true;
                state.displayDistillateFill = clamp((state.progress - 0.30) / 0.68, 0.04, 1) * 0.72;
            }
            syncControlsUI();
        });

        ui.resetBtn.addEventListener("click", resetSimulation);

        ui.condenserBtn.addEventListener("click", () => openModal("condenser"));
        ui.waterFlowBtn.addEventListener("click", () => openModal("waterflow"));
        ui.granulesBtn.addEventListener("click", () => openModal("granules"));

        ui.replayWaterFlowBtn.addEventListener("click", () => {
            state.waterFlowClock = 0;
        });

        ui.summaryBtn.addEventListener("click", () => {
            state.summaryOpen = !state.summaryOpen;
            ui.summaryCard.style.display = state.summaryOpen ? "block" : "none";
            syncControlsUI();
        });

        controlsEl.querySelectorAll("[data-close-modal]").forEach((btn) => {
            btn.addEventListener("click", closeAllModals);
        });
        [ui.modalCondenser, ui.modalWaterFlow, ui.modalGranules].forEach((m) => {
            m.addEventListener("click", (e) => {
                if (e.target === m) closeAllModals();
            });
        });

        keydownHandler = (e) => {
            if (e.key === "Escape") closeAllModals();
        };
        window.addEventListener("keydown", keydownHandler);

        initSimulation();
        syncControlsUI();
        updateStatusAndTips();
    }

    function resetSimulation() {
        state.isPlaying = false;
        state.progress = 0;
        ui.progSlider.value = "0";
        ui.progDisplay.textContent = "0%";
        initSimulation();
        syncControlsUI();
        updateStatusAndTips();
    }

    window.WaterApp.registerModule({
        id: "mod3",
        titleZh: "模組三：蒸餾法實驗",
        titleEn: "Distillation Lab",
        statusTitle: "蒸餾水（右杯）雜質檢查",
        mount,
        unmount() {
            state.isPlaying = false;
            state.activeModal = "none";
            if (keydownHandler) {
                window.removeEventListener("keydown", keydownHandler);
                keydownHandler = null;
            }
        },
        update,
        render,
        onGlobalStateChange() {
            updateStatusAndTips();
        },
    });
})();