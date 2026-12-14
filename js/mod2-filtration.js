/**
 * js/mod2-filtration.js
 * 模組二：過濾法（Filtration）
 */
(function () {
    const { utils, draw, setTip } = window.WaterApp;
    const { clamp, lerp, smoothstep } = utils;

    const LARGE_COUNT = 16;
    const SMALL_COUNT = 26;
    const SOLUBLE_COUNT = 44;
    const MICROBE_COUNT = 22;

    // 微觀放大鏡專用粒子數量（確保完結時下方水層保留大量可溶雜質與微生物）
    const ZOOM_LARGE_COUNT = 10;
    const ZOOM_SMALL_COUNT = 16;
    const ZOOM_SOLUBLE_COUNT = 60;
    const ZOOM_MICROBE_COUNT = 28;

    const state = {
        isPlaying: false,
        progress: 0,              // 0 ~ 1 主實驗過濾進度
        activeModal: "none",      // 'none' | 'filter'
        noteOpen: false,
        particles: [],            // 主實驗粒子
        dripDrops: [],            // 漏斗嘴滴落水珠
        // 微觀放大鏡狀態
        zoomPlaying: true,
        zoomProgress: 0,          // 0 ~ 1 微觀過濾動畫進度
        zoomLarge: [],
        zoomSmall: [],
        zoomSoluble: [],
        zoomMicrobes: [],
    };

    let ui = {};
    let keydownHandler = null;

    // 初始化主實驗粒子
    function initSimulation() {
        const list = [];

        // 1. 較大的不可溶雜質（留在濾紙上）
        for (let i = 0; i < LARGE_COUNT; i++) {
            const sides = 5 + Math.floor(Math.random() * 3);
            const verts = [];
            const baseR = 3.8 + Math.random() * 1.8;
            let maxR = 0;
            for (let s = 0; s < sides; s++) {
                const ang = (s / sides) * Math.PI * 2;
                const r = baseR * (0.75 + Math.random() * 0.35);
                if (r > maxR) maxR = r;
                verts.push({ x: Math.cos(ang) * r, y: Math.sin(ang) * r });
            }
            list.push({
                type: "large",
                nx: (Math.random() - 0.5) * 1.4,
                ny: 0.15 + Math.random() * 0.75,
                targetSlot: (i / LARGE_COUNT - 0.5) * 1.35,
                rot: Math.random() * Math.PI * 2,
                boundR: maxR + 1,
                verts,
                color: i % 2 === 0 ? "#8b5a2b" : "#70421c",
                phase: Math.random() * Math.PI * 2,
            });
        }

        // 2. 較小的不可溶雜質（同樣被濾紙阻隔，留在濾紙上）
        for (let i = 0; i < SMALL_COUNT; i++) {
            list.push({
                type: "small",
                nx: (Math.random() - 0.5) * 1.5,
                ny: 0.10 + Math.random() * 0.80,
                targetSlot: (i / SMALL_COUNT - 0.5) * 1.55,
                r: 2.1 + Math.random() * 0.9,
                phase: Math.random() * Math.PI * 2,
            });
        }

        // 3. 可溶雜質（穿過濾紙並全數保留在下方燒杯濾液中）
        for (let i = 0; i < SOLUBLE_COUNT; i++) {
            list.push({
                type: "soluble",
                passAt: (i / SOLUBLE_COUNT) * 0.82 + Math.random() * 0.08,
                upperNx: (Math.random() - 0.5) * 1.3,
                upperNy: 0.15 + Math.random() * 0.75,
                lowerNx: (Math.random() - 0.5) * 1.68,
                lowerNy: 0.08 + Math.random() * 0.84,
                r: 2.3 + Math.random() * 0.9,
                phase: Math.random() * Math.PI * 2,
            });
        }

        // 4. 微生物（穿過濾紙並保留在下方燒杯濾液中持續游動）
        for (let i = 0; i < MICROBE_COUNT; i++) {
            const ang = Math.random() * Math.PI * 2;
            const spd = 0.24 + Math.random() * 0.16;
            list.push({
                type: "microbe",
                passAt: (i / MICROBE_COUNT) * 0.80 + Math.random() * 0.10,
                upperNx: (Math.random() - 0.5) * 1.1,
                upperNy: 0.20 + Math.random() * 0.65,
                lowerNx: (Math.random() - 0.5) * 1.50,
                lowerNy: 0.14 + Math.random() * 0.72,
                vx: Math.cos(ang) * spd,
                vy: Math.sin(ang) * spd,
                heading: ang,
                phase: Math.random() * Math.PI * 2,
            });
        }

        state.particles = list;
        state.dripDrops = [
            { yFrac: 0.15 },
            { yFrac: 0.62 },
        ];
    }

    // 初始化濾紙微觀放大鏡粒子
    function initFilterZoomParticles() {
        state.zoomPlaying = true;
        state.zoomProgress = 0;

        // 5 個微孔中心水平比例位置（對應繪製時的 5 道濾紙微孔）
        const poreXs = [0.20, 0.35, 0.50, 0.65, 0.80];

        // 1. 較大的不可溶雜質（體積大於微孔，被阻隔在濾紙上方）
        state.zoomLarge = Array.from({ length: ZOOM_LARGE_COUNT }, (_, i) => {
            const sides = 6;
            const baseR = 8.5 + (i % 3) * 1.6;
            const verts = [];
            for (let s = 0; s < sides; s++) {
                const a = (s / sides) * Math.PI * 2;
                const r = baseR * (0.78 + ((i + s) % 3) * 0.12);
                verts.push({ x: Math.cos(a) * r, y: Math.sin(a) * r });
            }
            const startX = 0.12 + ((i + 0.5) / ZOOM_LARGE_COUNT) * 0.76;
            const startY = 0.12 + (i % 3) * 0.14;
            return {
                startX,
                startY,
                targetX: clamp(startX + (Math.random() - 0.5) * 0.04, 0.10, 0.90),
                boundR: baseR + 1.5,
                rot: (i * 0.7) % (Math.PI * 2),
                verts,
                color: i % 2 === 0 ? "#8b5a2b" : "#70421c",
                arriveAt: 0.25 + (i / ZOOM_LARGE_COUNT) * 0.45,
            };
        });

        // 2. 較小的不可溶雜質（同樣大於微孔，卡在微孔上方無法通過）
        state.zoomSmall = Array.from({ length: ZOOM_SMALL_COUNT }, (_, i) => {
            const poreX = poreXs[i % poreXs.length];
            const offset = ((Math.floor(i / poreXs.length) % 2 === 0 ? -1 : 1) * 0.028) + (Math.random() - 0.5) * 0.015;
            return {
                startX: clamp(poreX + (Math.random() - 0.5) * 0.12, 0.09, 0.91),
                startY: 0.10 + (i % 4) * 0.13,
                targetX: clamp(poreX + offset, 0.09, 0.91),
                r: 4.3 + (i % 3) * 0.55,
                arriveAt: 0.22 + (i / ZOOM_SMALL_COUNT) * 0.52,
                phase: Math.random() * Math.PI * 2,
            };
        });

        // 3. 可溶雜質（60 粒，12×5 均勻分佈於下方濾液，確保 100% 穿過並保留在下方水中）
        const solCols = 12;
        const solRows = Math.ceil(ZOOM_SOLUBLE_COUNT / solCols);
        state.zoomSoluble = Array.from({ length: ZOOM_SOLUBLE_COUNT }, (_, i) => {
            const poreX = poreXs[i % poreXs.length];
            const col = i % solCols;
            const row = Math.floor(i / solCols);
            const lowerX = clamp(0.06 + (col / (solCols - 1)) * 0.88 + (Math.random() - 0.5) * 0.04, 0.05, 0.95);
            const lowerY = clamp(0.08 + (row / Math.max(1, solRows - 1)) * 0.84 + (Math.random() - 0.5) * 0.06, 0.06, 0.94);
            return {
                poreX,
                startX: clamp(poreX + (Math.random() - 0.5) * 0.14, 0.08, 0.92),
                startY: 0.08 + (i % 5) * 0.14,
                lowerX,
                lowerY,
                passStart: (i / ZOOM_SOLUBLE_COUNT) * 0.66,
                passDur: 0.20 + (i % 4) * 0.015, // 最遲於 0.91 完成穿孔，完結時 100% 留在下方
                r: 2.8 + (i % 3) * 0.45,
                phase: Math.random() * Math.PI * 2,
            };
        });

        // 4. 微生物（28 隻，7×4 均勻分佈於下方濾液，完結時全數留在下方水中持續游動）
        const micCols = 7;
        const micRows = Math.ceil(ZOOM_MICROBE_COUNT / micCols);
        state.zoomMicrobes = Array.from({ length: ZOOM_MICROBE_COUNT }, (_, i) => {
            const poreX = poreXs[i % poreXs.length];
            const ang = Math.random() * Math.PI * 2;
            const spd = 0.075 + Math.random() * 0.045;
            const col = i % micCols;
            const row = Math.floor(i / micCols);
            return {
                poreX,
                startX: clamp(poreX + (Math.random() - 0.5) * 0.12, 0.10, 0.90),
                startY: 0.10 + (i % 4) * 0.15,
                passStart: (i / ZOOM_MICROBE_COUNT) * 0.64,
                passDur: 0.22 + (i % 3) * 0.02, // 最遲於 0.90 完成穿孔，完結時 100% 留在下方
                nx: clamp(0.09 + (col / (micCols - 1)) * 0.82 + (Math.random() - 0.5) * 0.05, 0.07, 0.93),
                ny: clamp(0.12 + (row / Math.max(1, micRows - 1)) * 0.76 + (Math.random() - 0.5) * 0.07, 0.09, 0.91),
                vx: Math.cos(ang) * spd,
                vy: Math.sin(ang) * spd,
                heading: ang,
                phase: Math.random() * Math.PI * 2,
            };
        });
    }

    // 更新模擬狀態
    function update(dt, clock) {
        if (state.isPlaying) {
            state.progress += dt * 0.09; // 約 11 秒完成整個過濾示範
            if (state.progress >= 1) {
                state.progress = 1;
                state.isPlaying = false;
            }
            ui.progSlider.value = Math.round(state.progress * 100);
            ui.progDisplay.textContent = Math.round(state.progress * 100) + "%";
            syncControlsUI();
        }

        // 主實驗漏斗嘴滴水動畫
        if (state.progress > 0.02 && state.progress < 0.99) {
            const dropSpeed = state.isPlaying ? 1.15 : 0.45;
            for (const d of state.dripDrops) {
                d.yFrac = (d.yFrac + dt * dropSpeed) % 1;
            }
        }

        // 主實驗微生物游動（無論在上方漏斗或下方燒杯均保持活躍）
        for (const p of state.particles) {
            if (p.type !== "microbe") continue;
            p.lowerNx += p.vx * dt;
            p.lowerNy += p.vy * dt;
            if (Math.random() < 0.04) {
                const turn = (Math.random() - 0.5) * 1.1;
                const c = Math.cos(turn), s = Math.sin(turn);
                const nvx = p.vx * c - p.vy * s;
                const nvy = p.vx * s + p.vy * c;
                p.vx = nvx;
                p.vy = nvy;
            }
            if (p.lowerNx < -0.78) { p.lowerNx = -0.78; p.vx = Math.abs(p.vx); }
            if (p.lowerNx > 0.78) { p.lowerNx = 0.78; p.vx = -Math.abs(p.vx); }
            if (p.lowerNy < 0.12) { p.lowerNy = 0.12; p.vy = Math.abs(p.vy); }
            if (p.lowerNy > 0.88) { p.lowerNy = 0.88; p.vy = -Math.abs(p.vy); }
            p.heading = Math.atan2(p.vy, p.vx);
        }

        // 微觀放大鏡動畫更新
        if (state.activeModal === "filter") {
            if (state.zoomPlaying) {
                state.zoomProgress += dt * 0.13; // 約 7.7 秒播放完整微觀過濾過程
                if (state.zoomProgress >= 1) {
                    state.zoomProgress = 1;
                    state.zoomPlaying = false;
                }
            }

            // 下方水層內的微生物持續游動並嚴格限制在下方水層範圍內（完結時全數保留）
            for (const m of state.zoomMicrobes) {
                const passed = state.zoomProgress >= m.passStart + m.passDur;
                if (!passed) continue;

                m.nx += m.vx * dt;
                m.ny += m.vy * dt;
                if (Math.random() < 0.045) {
                    const turn = (Math.random() - 0.5) * 1.2;
                    const c = Math.cos(turn), s = Math.sin(turn);
                    const nvx = m.vx * c - m.vy * s;
                    const nvy = m.vx * s + m.vy * c;
                    m.vx = nvx;
                    m.vy = nvy;
                }
                if (m.nx < 0.06) { m.nx = 0.06; m.vx = Math.abs(m.vx); }
                if (m.nx > 0.94) { m.nx = 0.94; m.vx = -Math.abs(m.vx); }
                if (m.ny < 0.08) { m.ny = 0.08; m.vy = Math.abs(m.vy); }
                if (m.ny > 0.92) { m.ny = 0.92; m.vy = -Math.abs(m.vy); }
                m.heading = Math.atan2(m.vy, m.vx);
            }
        }

        updateStatusAndTips();
    }

    // 主畫布繪製
    function render(ctx, W, H, clock) {
        const microView = window.WaterApp.state.microView;
        const showEnglish = window.WaterApp.state.showEnglish;
        const p = state.progress;

        const tableY = H * 0.88;
        ctx.fillStyle = microView ? "rgba(0,0,0,0.28)" : "rgba(15,23,42,0.08)";
        ctx.fillRect(0, tableY, W, 3);

        const cx = W * 0.48;
        const funnelTopY = H * 0.12;
        const funnelTopHalfW = Math.min(86, W * 0.14);
        const funnelNeckHalfW = 9;
        const funnelConeBotY = funnelTopY + 112;
        const stemBotY = funnelConeBotY + 52;

        const bW = Math.min(144, W * 0.22);
        const bH = 132;
        const bX = cx - bW / 2;
        const bY = tableY - bH + 4;

        // ---------------------------------------------------------
        // 1. 鐵架台與漏斗圈（支撐漏斗）
        // ---------------------------------------------------------
        const standX = cx - funnelTopHalfW - 44;
        ctx.save();
        ctx.fillStyle = microView ? "#475569" : "#334155";
        ctx.fillRect(standX - 24, tableY - 8, 48, 8);
        ctx.fillRect(standX - 4, funnelTopY - 14, 8, tableY - 8 - (funnelTopY - 14));
        ctx.strokeStyle = microView ? "#64748b" : "#475569";
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(standX, funnelTopY + 56);
        ctx.lineTo(cx - funnelTopHalfW * 0.56, funnelTopY + 56);
        ctx.stroke();
        ctx.restore();

        // ---------------------------------------------------------
        // 2. 漏斗、摺疊濾紙與上方未過濾泥水
        // ---------------------------------------------------------
        const upperWaterFrac = clamp(0.76 * (1 - p), 0, 0.76);
        const upperWaterTopY = lerp(funnelConeBotY - 10, funnelTopY + 22, upperWaterFrac / 0.76);

        ctx.save();
        // 濾紙錐形背景
        ctx.beginPath();
        ctx.moveTo(cx - funnelTopHalfW + 6, funnelTopY + 6);
        ctx.lineTo(cx + funnelTopHalfW - 6, funnelTopY + 6);
        ctx.lineTo(cx, funnelConeBotY - 4);
        ctx.closePath();
        ctx.fillStyle = microView ? "rgba(241, 245, 249, 0.16)" : "#fffbeb";
        ctx.fill();
        ctx.strokeStyle = microView ? "#cbd5e1" : "#d97706";
        ctx.lineWidth = 1.6;
        ctx.setLineDash([4, 3]);
        ctx.stroke();
        ctx.setLineDash([]);

        // 漏斗上方剩餘泥水裁切
        if (upperWaterFrac > 0.02) {
            ctx.save();
            ctx.beginPath();
            ctx.moveTo(cx - funnelTopHalfW + 8, funnelTopY + 8);
            ctx.lineTo(cx + funnelTopHalfW - 8, funnelTopY + 8);
            ctx.lineTo(cx, funnelConeBotY - 6);
            ctx.closePath();
            ctx.clip();

            ctx.fillStyle = microView ? "rgba(56, 189, 248, 0.24)" : "rgba(172, 136, 78, 0.86)";
            ctx.fillRect(cx - funnelTopHalfW, upperWaterTopY, funnelTopHalfW * 2, funnelConeBotY - upperWaterTopY);
            ctx.restore();
        }

        // 繪製留在漏斗濾紙上的雜質，以及尚未穿過濾紙的可溶雜質與微生物
        for (const item of state.particles) {
            if (item.type === "large" || item.type === "small") {
                const settle = smoothstep(clamp(p * 1.25, 0, 1));
                const curNx = lerp(item.nx, item.targetSlot, settle);
                const coneY = lerp(funnelTopY + 24, funnelConeBotY - 14, clamp(item.ny + settle * 0.55, 0.12, 0.94));
                const halfSpan = lerp(funnelTopHalfW - 14, 10, (coneY - funnelTopY) / (funnelConeBotY - funnelTopY));
                const px = cx + curNx * halfSpan;

                if (item.type === "large") {
                    draw.largeParticle(ctx, px, coneY, item.verts, item.rot, item.color, microView);
                } else {
                    draw.smallParticle(ctx, px, coneY, item.r, microView);
                }
            } else if (p < item.passAt && upperWaterFrac > 0.05) {
                if (!microView) continue;
                const localFrac = clamp(p / Math.max(0.05, item.passAt), 0, 1);
                const py = lerp(upperWaterTopY + 8, funnelConeBotY - 12, clamp(item.upperNy * (1 - localFrac * 0.4) + localFrac * 0.6, 0.1, 0.95));
                const halfSpan = lerp(funnelTopHalfW - 16, 8, (py - funnelTopY) / (funnelConeBotY - funnelTopY));
                const px = cx + item.upperNx * halfSpan;
                if (item.type === "soluble") {
                    draw.solubleParticle(ctx, px, py, item.r, clock, item.phase);
                } else if (item.type === "microbe") {
                    ctx.save();
                    ctx.translate(px, py);
                    ctx.scale(0.75, 0.75);
                    draw.microbe(ctx, 0, 0, item.heading, clock, item.phase, false);
                    ctx.restore();
                }
            }
        }

        // 玻璃漏斗外框
        ctx.strokeStyle = microView ? "#94a3b8" : "#475569";
        ctx.lineWidth = 2.4;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.beginPath();
        ctx.moveTo(cx - funnelTopHalfW, funnelTopY);
        ctx.lineTo(cx - funnelNeckHalfW, funnelConeBotY);
        ctx.lineTo(cx - funnelNeckHalfW, stemBotY);
        ctx.moveTo(cx + funnelTopHalfW, funnelTopY);
        ctx.lineTo(cx + funnelNeckHalfW, funnelConeBotY);
        ctx.lineTo(cx + funnelNeckHalfW, stemBotY - 10);
        ctx.stroke();
        ctx.restore();

        // ---------------------------------------------------------
        // 3. 下方接收燒杯與濾液（保留所有穿過濾紙的微生物與可溶雜質）
        // ---------------------------------------------------------
        const filtrateFill = clamp(p, 0, 1) * 0.74;
        const innerPad = 8;
        const liquidMaxH = bH - 18;
        const liquidH = liquidMaxH * filtrateFill;
        const liquidTopY = bY + bH - 7 - liquidH;

        // 滴落水珠
        if (p > 0.02 && p < 0.99) {
            for (const d of state.dripDrops) {
                const dy = lerp(stemBotY + 3, Math.max(stemBotY + 12, liquidTopY), d.yFrac);
                ctx.save();
                ctx.beginPath();
                ctx.moveTo(cx, dy - 5);
                ctx.quadraticCurveTo(cx + 3.6, dy + 2, cx, dy + 4.2);
                ctx.quadraticCurveTo(cx - 3.6, dy + 2, cx, dy - 5);
                ctx.fillStyle = microView ? "#38bdf8" : "rgba(56, 189, 248, 0.88)";
                ctx.fill();
                ctx.restore();
            }
        }

        ctx.save();
        ctx.translate(bX, bY);
        if (liquidH > 2) {
            ctx.save();
            ctx.beginPath();
            ctx.roundRect(innerPad, bH - 7 - liquidH, bW - innerPad * 2, liquidH, [2, 2, 10, 10]);
            ctx.clip();

            const g = ctx.createLinearGradient(0, bH - 7 - liquidH, 0, bH - 7);
            if (microView) {
                g.addColorStop(0, "rgba(56, 189, 248, 0.22)");
                g.addColorStop(1, "rgba(14, 165, 233, 0.34)");
            } else {
                g.addColorStop(0, "rgba(186, 230, 253, 0.55)");
                g.addColorStop(1, "rgba(125, 211, 252, 0.70)");
            }
            ctx.fillStyle = g;
            ctx.fillRect(innerPad, bH - 7 - liquidH, bW - innerPad * 2, liquidH);

            // 顯微透視鏡下：繪製所有已穿過濾紙並保留在下方燒杯中的可溶雜質與微生物
            if (microView && liquidH > 12) {
                const minLiqY = bH - 7 - liquidH + 8;
                const maxLiqY = bH - 13;
                for (const item of state.particles) {
                    if (item.type !== "soluble" && item.type !== "microbe") continue;
                    if (p < item.passAt) continue;

                    const px = bW / 2 + item.lowerNx * (bW / 2 - innerPad - 8);
                    const py = lerp(minLiqY, maxLiqY, item.lowerNy);
                    if (item.type === "soluble") {
                        draw.solubleParticle(ctx, px, py, item.r, clock, item.phase);
                    } else {
                        ctx.save();
                        ctx.translate(px, py);
                        ctx.scale(0.80, 0.80);
                        draw.microbe(ctx, 0, 0, item.heading, clock, item.phase, false);
                        ctx.restore();
                    }
                }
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
        // 4. 儀器與重點標註
        // ---------------------------------------------------------
        ctx.save();
        const labelColor = microView ? "#e2e8f0" : "#1e293b";
        const subColor = microView ? "#94a3b8" : "#64748b";

        const tagX = cx + funnelTopHalfW + 18;
        const tagY = funnelTopY + 46;
        ctx.strokeStyle = microView ? "#94a3b8" : "#64748b";
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(tagX - 6, tagY - 4);
        ctx.lineTo(cx + funnelTopHalfW * 0.62, tagY + 4);
        ctx.stroke();

        ctx.textAlign = "left";
        ctx.font = "700 12.5px 'PingFang HK', 'Microsoft JhengHei', sans-serif";
        ctx.fillStyle = labelColor;
        ctx.fillText(p > 0.25 ? "濾紙與殘渣（所有不可溶雜質）" : "濾紙 (Filter paper)", tagX, tagY);
        if (showEnglish) {
            ctx.fillStyle = subColor;
            ctx.font = "500 10.5px sans-serif";
            ctx.fillText(p > 0.25 ? "Filter paper & residue" : "Traps all insoluble impurities", tagX, tagY + 15);
        }

        ctx.fillStyle = labelColor;
        ctx.font = "700 12.5px 'PingFang HK', 'Microsoft JhengHei', sans-serif";
        ctx.fillText(showEnglish ? "漏斗 (Filter funnel)" : "漏斗", tagX, funnelConeBotY - 8);

        ctx.textAlign = "center";
        ctx.font = "700 13px 'PingFang HK', 'Microsoft JhengHei', sans-serif";
        ctx.fillStyle = labelColor;
        ctx.fillText(p > 0.08 ? "濾液（清澈但仍含可溶雜質與微生物）" : "接收燒杯", cx, tableY + 21);
        if (showEnglish) {
            ctx.fillStyle = subColor;
            ctx.font = "500 11px sans-serif";
            ctx.fillText(p > 0.08 ? "Filtrate (Still contains soluble impurities & microorganisms)" : "Receiving beaker", cx, tableY + 37);
        }

        if (microView && p > 0.25) {
            const warnX = bX + bW + 16;
            const warnY = bY + bH * 0.42;
            if (warnX + 168 < W) {
                ctx.beginPath();
                ctx.roundRect(warnX, warnY, 166, 44, 8);
                ctx.fillStyle = "rgba(220, 38, 38, 0.9)";
                ctx.fill();
                ctx.fillStyle = "#ffffff";
                ctx.textAlign = "left";
                ctx.font = "700 11.5px 'PingFang HK', 'Microsoft JhengHei', sans-serif";
                ctx.fillText("⚠️ 仍含可溶雜質與微生物", warnX + 10, warnY + 18);
                ctx.font = "600 10.5px 'PingFang HK', 'Microsoft JhengHei', sans-serif";
                ctx.fillText("不可直接飲用！", warnX + 10, warnY + 35);
            }
        }
        ctx.restore();

        // ---------------------------------------------------------
        // 5. 若濾紙微觀放大鏡開啟，同步繪製微觀動畫
        // ---------------------------------------------------------
        if (state.activeModal === "filter") {
            renderFilterZoomModal(clock);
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

    // =========================================================================
    // 彈出視窗：濾紙微觀放大鏡（完結時保留大量微生物和可溶雜質在下方水中）
    // =========================================================================
    function renderFilterZoomModal(clock) {
        const info = prepModalCanvas(ui.filterCanvas);
        if (!info) return;
        const { c, W, H } = info;
        const microView = window.WaterApp.state.microView;
        const zp = state.zoomProgress;

        // 背景
        c.fillStyle = microView ? "#0f172a" : "#f8fafc";
        c.fillRect(0, 0, W, H);

        const padX = 24;
        const basinW = W - padX * 2;
        const upperTopY = 34;
        const filterTopY = H * 0.36;
        const filterBotY = H * 0.44;
        const lowerBotY = H - 36;
        const upperH = filterTopY - upperTopY;
        const lowerH = lowerBotY - filterBotY;

        // ---------------------------------------------------------
        // 1. 上方水層（未過濾泥水）與下方水層（濾液）背景
        // ---------------------------------------------------------
        const upperDrop = zp * (upperH * 0.34);
        const curUpperTop = upperTopY + upperDrop;

        c.fillStyle = microView ? "rgba(56, 189, 248, 0.16)" : "rgba(217, 185, 134, 0.34)";
        c.fillRect(padX, curUpperTop, basinW, filterTopY - curUpperTop);

        // 下方水層（濾液區：清澈透亮，清楚展示保留的大量微生物與可溶雜質）
        const lowerGrad = c.createLinearGradient(0, filterBotY, 0, lowerBotY);
        if (microView) {
            lowerGrad.addColorStop(0, "rgba(14, 165, 233, 0.18)");
            lowerGrad.addColorStop(1, "rgba(2, 132, 199, 0.32)");
        } else {
            lowerGrad.addColorStop(0, "rgba(240, 249, 255, 0.65)");
            lowerGrad.addColorStop(1, "rgba(224, 242, 254, 0.80)");
        }
        c.fillStyle = lowerGrad;
        c.fillRect(padX, filterBotY, basinW, lowerH);

        // ---------------------------------------------------------
        // 2. 中層濾紙纖維與 5 道微孔（Pores）
        // ---------------------------------------------------------
        const poreXs = [0.20, 0.35, 0.50, 0.65, 0.80];
        const poreHalfW = 12;

        // 繪製濾紙纖維段（與容器左右內緣 padX ~ padX + basinW 精準對齊）
        const edges = [padX];
        for (const pxFrac of poreXs) {
            const px = padX + pxFrac * basinW;
            edges.push(px - poreHalfW, px + poreHalfW);
        }
        edges.push(padX + basinW);

        for (let i = 0; i < edges.length; i += 2) {
            const segX = edges[i];
            const segW = edges[i + 1] - segX;
            if (segW <= 1) continue;

            c.save();
            c.beginPath();
            c.roundRect(segX, filterTopY, segW, filterBotY - filterTopY, 5);
            c.fillStyle = microView ? "#334155" : "#fef3c7";
            c.fill();
            c.strokeStyle = microView ? "#94a3b8" : "#d97706";
            c.lineWidth = 1.6;
            c.stroke();

            // 纖維紋理線
            c.strokeStyle = microView ? "rgba(203, 213, 225, 0.35)" : "rgba(180, 83, 9, 0.25)";
            c.lineWidth = 1.1;
            c.beginPath();
            c.moveTo(segX + 5, (filterTopY + filterBotY) / 2 - 2);
            c.lineTo(segX + segW - 5, (filterTopY + filterBotY) / 2 + 2);
            c.stroke();
            c.restore();
        }

        // 微孔內向下水流指示小箭頭
        c.fillStyle = microView ? "rgba(125, 211, 252, 0.55)" : "rgba(2, 132, 199, 0.45)";
        const arrowShift = (clock * 18) % 14;
        for (const pxFrac of poreXs) {
            const px = padX + pxFrac * basinW;
            const ay = filterTopY + 4 + arrowShift;
            if (ay < filterBotY - 3) {
                c.beginPath();
                c.moveTo(px, ay + 4);
                c.lineTo(px - 3.5, ay - 2);
                c.lineTo(px + 3.5, ay - 2);
                c.closePath();
                c.fill();
            }
        }

        // ---------------------------------------------------------
        // 3. 繪製四種粒子：
        //    (A) 較大及較小不可溶雜質 -> 全數阻隔在濾紙上方
        //    (B) 60 粒可溶雜質與 28 隻微生物 -> 穿過微孔並全數保留在下方水層
        // ---------------------------------------------------------
        // (A1) 較大的不可溶雜質
        for (const item of state.zoomLarge) {
            const moveFrac = smoothstep(clamp(zp / item.arriveAt, 0, 1));
            const xFrac = lerp(item.startX, item.targetX, moveFrac);
            const startY = upperTopY + item.startY * (upperH - 26);
            const stopY = filterTopY - item.boundR - 1;
            const py = lerp(startY, stopY, moveFrac);
            const px = padX + xFrac * basinW;
            draw.largeParticle(c, px, py, item.verts, item.rot, item.color, microView);
        }

        // (A2) 較小的不可溶雜質（卡在微孔上方）
        for (const item of state.zoomSmall) {
            const moveFrac = smoothstep(clamp(zp / item.arriveAt, 0, 1));
            const xFrac = lerp(item.startX, item.targetX, moveFrac);
            const startY = upperTopY + item.startY * (upperH - 18);
            const stopY = filterTopY - item.r - 1;
            const py = lerp(startY, stopY, moveFrac);
            const px = padX + xFrac * basinW;
            draw.smallParticle(c, px, py, item.r, microView);
        }

        // (B1) 可溶雜質（60 粒全數穿過微孔並永久保留在下方水中）
        for (const item of state.zoomSoluble) {
            let px, py;
            if (zp < item.passStart) {
                const preFrac = clamp(zp / Math.max(0.05, item.passStart), 0, 1);
                const xFrac = lerp(item.startX, item.poreX, preFrac * 0.75);
                const startY = upperTopY + item.startY * (upperH - 16);
                py = lerp(startY, filterTopY - 6, preFrac);
                px = padX + xFrac * basinW;
            } else if (zp < item.passStart + item.passDur) {
                const u = (zp - item.passStart) / item.passDur;
                if (u < 0.45) {
                    const poreU = u / 0.45;
                    px = padX + item.poreX * basinW + Math.sin(clock * 6 + item.phase) * 2;
                    py = lerp(filterTopY - 6, filterBotY + 8, poreU);
                } else {
                    const spreadU = smoothstep((u - 0.45) / 0.55);
                    const xFrac = lerp(item.poreX, item.lowerX, spreadU);
                    const targetY = filterBotY + 10 + item.lowerY * (lowerH - 20);
                    px = padX + xFrac * basinW;
                    py = lerp(filterBotY + 8, targetY, spreadU);
                }
            } else {
                const driftX = Math.sin(clock * 1.8 + item.phase) * 3.0;
                const driftY = Math.cos(clock * 1.5 + item.phase) * 2.4;
                px = clamp(padX + item.lowerX * basinW + driftX, padX + 8, padX + basinW - 8);
                py = clamp(filterBotY + 10 + item.lowerY * (lowerH - 20) + driftY, filterBotY + 8, lowerBotY - 8);
            }
            draw.solubleParticle(c, px, py, item.r, clock, item.phase);
        }

        // (B2) 微生物（28 隻全數穿過微孔並永久保留在下方水中持續游動）
        for (const m of state.zoomMicrobes) {
            let px, py, heading;
            if (zp < m.passStart) {
                const preFrac = clamp(zp / Math.max(0.05, m.passStart), 0, 1);
                const xFrac = lerp(m.startX, m.poreX, preFrac * 0.8);
                const startY = upperTopY + m.startY * (upperH - 20);
                py = lerp(startY, filterTopY - 10, preFrac);
                px = padX + xFrac * basinW;
                heading = Math.PI / 2 + Math.sin(clock * 4 + m.phase) * 0.25;
            } else if (zp < m.passStart + m.passDur) {
                const u = (zp - m.passStart) / m.passDur;
                if (u < 0.55) {
                    const poreU = u / 0.55;
                    px = padX + m.poreX * basinW;
                    py = lerp(filterTopY - 10, filterBotY + 14, poreU);
                    heading = Math.PI / 2;
                } else {
                    const swimU = smoothstep((u - 0.55) / 0.45);
                    const targetX = padX + m.nx * basinW;
                    const targetY = filterBotY + 14 + m.ny * (lowerH - 28);
                    px = lerp(padX + m.poreX * basinW, targetX, swimU);
                    py = lerp(filterBotY + 14, targetY, swimU);
                    heading = Math.atan2(targetY - (filterBotY + 14), targetX - (padX + m.poreX * basinW));
                }
            } else {
                px = padX + m.nx * basinW;
                py = filterBotY + 14 + m.ny * (lowerH - 28);
                heading = m.heading;
            }

            c.save();
            c.translate(px, py);
            c.scale(0.85, 0.85);
            draw.microbe(c, 0, 0, heading, clock, m.phase, false);
            c.restore();
        }

        // ---------------------------------------------------------
        // 4. 容器外框與區域文字標註（不遮擋水層內任何粒子）
        // ---------------------------------------------------------
        c.strokeStyle = microView ? "#64748b" : "#94a3b8";
        c.lineWidth = 2;
        c.strokeRect(padX, upperTopY, basinW, lowerBotY - upperTopY);

        c.font = "700 12px 'PingFang HK', 'Microsoft JhengHei', sans-serif";
        c.textAlign = "left";
        c.fillStyle = microView ? "#fde68a" : "#92400e";
        c.fillText("▲ 濾紙上方（殘渣）：大、小不可溶雜質均大於微孔，全被阻隔", padX + 4, 22);

        c.fillStyle = microView ? "#7dd3fc" : "#0369a1";
        if (zp >= 0.99) {
            c.fillText(
                `✅ 過濾完結：下方濾液保留 ${ZOOM_SOLUBLE_COUNT} 粒可溶雜質與 ${ZOOM_MICROBE_COUNT} 隻活躍微生物（均小於微孔）`,
                padX + 4,
                lowerBotY + 22
            );
        } else {
            c.fillText("▼ 濾紙下方（濾液）：可溶雜質與微生物均小於微孔，穿過並保留在水中", padX + 4, lowerBotY + 22);
        }
    }

    // 更新右側雜質檢查表與實驗引導提示
    function updateStatusAndTips() {
        const p = state.progress;
        const microView = window.WaterApp.state.microView;

        if (p < 0.04) {
            ui.stLarge.innerHTML = '<span class="pill pill-wait">尚未過濾</span>';
            ui.stSmall.innerHTML = '<span class="pill pill-wait">尚未過濾</span>';
            ui.stSoluble.innerHTML = '<span class="pill pill-wait">尚未過濾</span>';
            ui.stMicrobe.innerHTML = '<span class="pill pill-wait">尚未過濾</span>';
        } else if (p < 0.96) {
            ui.stLarge.innerHTML = '<span class="pill pill-yes">✓ 阻隔在濾紙上</span>';
            ui.stSmall.innerHTML = '<span class="pill pill-yes">✓ 阻隔在濾紙上</span>';
            ui.stSoluble.innerHTML = '<span class="pill pill-no">✗ 穿過濾紙進入濾液</span>';
            ui.stMicrobe.innerHTML = '<span class="pill pill-no">✗ 穿過濾紙進入濾液</span>';
        } else {
            ui.stLarge.innerHTML = '<span class="pill pill-yes">✓ 已移除（留在濾紙上）</span>';
            ui.stSmall.innerHTML = '<span class="pill pill-yes">✓ 已移除（留在濾紙上）</span>';
            ui.stSoluble.innerHTML = '<span class="pill pill-no">✗ 不能移除（留在濾液中）</span>';
            ui.stMicrobe.innerHTML = '<span class="pill pill-no">✗ 不能移除（在濾液中游動）</span>';
        }

        if (p < 0.04) {
            setTip(
                "<strong>💡 過濾法實驗引導</strong>" +
                "按<strong>「▶ 開始過濾」</strong>觀察泥水通過濾紙的過程；亦可點擊<strong>「🔍 放大濾紙（微觀過濾原理）」</strong>，看看為甚麼只有部分物質能穿過濾紙微孔！"
            );
        } else if (p < 0.96) {
            setTip(
                "<strong>⏳ 正在進行過濾⋯⋯</strong>" +
                "大、小的不可溶雜質都被阻隔在濾紙上形成<strong>殘渣</strong>；開啟<strong>「🔬 顯微透視鏡」</strong>，可看到<strong>可溶雜質</strong>和<strong>微生物</strong>正穿過濾紙進入下方濾液！",
                "blue"
            );
        } else if (microView) {
            setTip(
                "<strong>⚠️ 過濾完成！留意下方清澈濾液</strong>" +
                "在顯微透視鏡下，下方濾液雖然肉眼看來清澈，但<strong>仍保留大量可溶雜質與活躍游動的微生物</strong>，因此<strong>不可直接飲用</strong>！",
                "teal"
            );
        } else {
            setTip(
                "<strong>✅ 過濾完成！得到清澈的濾液</strong>" +
                "所有不可溶雜質已留在濾紙上。請開啟右上角<strong>「🔬 顯微透視鏡」</strong>或點擊<strong>「🔍 放大濾紙」</strong>，檢查濾液裡還剩下甚麼！",
                "teal"
            );
        }
    }

    function syncControlsUI() {
        ui.phaseBadge.textContent =
            state.progress >= 1
                ? "✅ 狀態：過濾完成（已得濾液）"
                : state.isPlaying
                    ? "💧 狀態：過濾進行中"
                    : "⏸ 狀態：準備就緒";

        ui.playBtn.innerHTML = state.isPlaying
            ? '⏸ 暫停過濾 <span class="en">Pause</span>'
            : state.progress >= 1
                ? '🔁 重新播放 <span class="en">Replay</span>'
                : '▶ 開始過濾 <span class="en">Filter</span>';

        ui.noteBtn.innerHTML = state.noteOpen
            ? '📖 收合考試重點 <span class="en">Hide</span>'
            : '📖 考點：濾液可否直接飲用？ <span class="en">Key Note</span>';
    }

    function openFilterModal() {
        state.activeModal = "filter";
        initFilterZoomParticles();
        ui.modalFilter.classList.add("open");
    }

    function closeFilterModal() {
        state.activeModal = "none";
        ui.modalFilter.classList.remove("open");
    }

    function mount(controlsEl, statusTbodyEl) {
        controlsEl.innerHTML = `
      <div class="slider-block">
        <div class="slider-header">
          <div class="slider-label">
            💧 過濾進度：<span id="m2ProgDisplay" class="time-value">0%</span>
          </div>
          <span id="m2PhaseBadge" class="phase-chip phase-alum">⏸ 狀態：準備就緒</span>
        </div>
        <input id="m2ProgSlider" type="range" min="0" max="100" step="1" value="0" />
      </div>

      <div class="btn-group">
        <button id="m2PlayBtn" class="btn btn-primary">▶ 開始過濾 <span class="en">Filter</span></button>
        <button id="m2FilterZoomBtn" class="btn btn-paper">🔍 放大濾紙（微觀過濾原理）</button>
        <button id="m2ResetBtn" class="btn btn-reset">↺ 重置 <span class="en">Reset</span></button>
      </div>

      <div class="btn-group sub-btn-group">
        <button id="m2NoteBtn" class="btn btn-decant">📖 考點：濾液可否直接飲用？ <span class="en">Key Note</span></button>
      </div>

      <div id="m2NoteCard" class="summary-card" style="display: none;">
        <div class="summary-title">📖 過濾法實驗考試重點 <span class="en">Filtration Exam Notes</span></div>
        <div class="modal-note" style="margin-top: 8px;">
          <strong>1. 殘渣（Residue）與濾液（Filtrate）：</strong><br/>
          留在濾紙上的固體雜質稱為<strong>殘渣</strong>（包含較大及較小的不可溶雜質）；穿過濾紙流入下方燒杯的液體稱為<strong>濾液</strong>。<br/>
          <strong>2. 為甚麼清澈的濾液仍不可直接飲用？</strong><br/>
          因為<strong>可溶雜質（如鹽）</strong>和<strong>微生物（如細菌）</strong>的體積比濾紙的微孔還要小，會穿過濾紙並<strong>保留在下方的濾液中</strong>。
        </div>
      </div>

      <!-- 彈出視窗：濾紙微觀放大鏡 -->
      <div id="m2ModalFilter" class="modal-backdrop" role="dialog" aria-modal="true">
        <div class="modal-dialog modal-wide">
          <div class="modal-header">
            <h3>🔍 濾紙微觀放大鏡：為甚麼只有部分物質能穿過濾紙？</h3>
            <button type="button" class="modal-close" data-close-modal>✕</button>
          </div>
          <div class="modal-body">
            <div class="modal-canvas-wrap">
              <canvas id="m2FilterCanvas" class="modal-canvas"></canvas>
            </div>
            <div class="modal-note">
              <strong>💡 微觀原理解說：</strong>
              濾紙上有無數肉眼看不見的<strong>微孔（Pores）</strong>。<strong>較大及較小的不可溶雜質</strong>體積均大於微孔，因此全數被阻隔在濾紙上方；而<strong>可溶雜質</strong>和<strong>微生物</strong>體積比微孔小，會隨水流穿過微孔並<strong>保留在下方濾液中</strong>。
            </div>
          </div>
          <div class="modal-footer modal-footer-split">
            <button type="button" id="m2ReplayZoomBtn" class="btn btn-alum">↻ 重播微觀過濾過程</button>
            <button type="button" class="btn btn-primary" data-close-modal>明白了，返回實驗</button>
          </div>
        </div>
      </div>
    `;

        statusTbodyEl.innerHTML = `
      <tr><td>較大的不可溶雜質</td><td id="m2StLarge"></td></tr>
      <tr><td>較小的不可溶雜質</td><td id="m2StSmall"></td></tr>
      <tr><td>可溶雜質</td><td id="m2StSoluble"></td></tr>
      <tr><td>微生物</td><td id="m2StMicrobe"></td></tr>
    `;

        ui = {
            progDisplay: document.getElementById("m2ProgDisplay"),
            progSlider: document.getElementById("m2ProgSlider"),
            phaseBadge: document.getElementById("m2PhaseBadge"),
            playBtn: document.getElementById("m2PlayBtn"),
            filterZoomBtn: document.getElementById("m2FilterZoomBtn"),
            resetBtn: document.getElementById("m2ResetBtn"),
            noteBtn: document.getElementById("m2NoteBtn"),
            noteCard: document.getElementById("m2NoteCard"),
            modalFilter: document.getElementById("m2ModalFilter"),
            filterCanvas: document.getElementById("m2FilterCanvas"),
            replayZoomBtn: document.getElementById("m2ReplayZoomBtn"),
            stLarge: document.getElementById("m2StLarge"),
            stSmall: document.getElementById("m2StSmall"),
            stSoluble: document.getElementById("m2StSoluble"),
            stMicrobe: document.getElementById("m2StMicrobe"),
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
            state.progress = parseInt(ui.progSlider.value, 10) / 100;
            ui.progDisplay.textContent = Math.round(state.progress * 100) + "%";
            syncControlsUI();
        });

        ui.resetBtn.addEventListener("click", resetSimulation);
        ui.filterZoomBtn.addEventListener("click", openFilterModal);

        ui.replayZoomBtn.addEventListener("click", () => {
            initFilterZoomParticles();
        });

        ui.noteBtn.addEventListener("click", () => {
            state.noteOpen = !state.noteOpen;
            ui.noteCard.style.display = state.noteOpen ? "block" : "none";
            syncControlsUI();
        });

        controlsEl.querySelectorAll("[data-close-modal]").forEach((btn) => {
            btn.addEventListener("click", closeFilterModal);
        });
        ui.modalFilter.addEventListener("click", (e) => {
            if (e.target === ui.modalFilter) closeFilterModal();
        });

        keydownHandler = (e) => {
            if (e.key === "Escape") closeFilterModal();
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
        id: "mod2",
        titleZh: "模組二：過濾法實驗",
        titleEn: "Filtration Lab",
        statusTitle: "濾液（下方燒杯）雜質檢查",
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