/**
 * js/mod2-filtration.js
 * 模組二：過濾法（Filtration）
 *
 * 修正重點：
 * 1. 燒杯 A 傾斜與水位下降時，按即時傾角與水平液面動態計算水內安全邊界，
 *    確保四種雜質圖示完全浸於水中且絕不被水位線切斷。
 * 2. 放大鏡內上層水位與穿過小孔的粒子完全同步：收水時上層水面平滑下降，
 *    停止從頂部生成新粒子，可溶雜質與微生物隨剩餘水層穿過小孔進入下層濾液，
 *    絕不出現在無水的空氣中。
 */
(function () {
    const { utils, draw, setTip } = window.WaterApp;
    const { clamp, lerp, easeOutQuad, smoothstep } = utils;

    const LARGE_COUNT = 22;
    const SMALL_COUNT = 34;
    const SOLUBLE_COUNT = 36;
    const MICROBE_COUNT = 14;

    const state = {
        isPlaying: false,
        progress: 0,           // 0 ~ 1（0% ~ 100% 過濾進度）
        showMagnifier: true,   // 是否顯示右側橫切面放大鏡
        quizAnswer: null,      // null | 'yes' | 'no'
        beakerParticles: [],
        residueParticles: [],
        drops: [],
        zoomStream: [],
        zoomBlocked: [],
    };

    let ui = {};
    let keydownHandler = null;

    // 計算放大鏡上層泥水水位比例（0 = 已排清，1 = 滿水位）
    function getMagnifierUpperWaterFrac(p) {
        if (p <= 0.04) return 0;
        if (p < 0.12) return smoothstep((p - 0.04) / 0.08);
        if (p <= 0.72) return 1;
        if (p < 0.94) return 1 - smoothstep((p - 0.72) / 0.22);
        return 0;
    }

    // 重置放大鏡內穿過小孔的粒子隊列（全部由頂部上方排隊進入，確保不殘留於下方）
    function resetZoomStream() {
        const zStream = [];
        for (let i = 0; i < 24; i++) {
            const isMicrobe = i < 7;
            zStream.push({
                type: isMicrobe ? "microbe" : "soluble",
                lane: i % 4,
                yNorm: -0.04 - (i / 24) * 0.92,
                speed: isMicrobe ? 0.20 + Math.random() * 0.05 : 0.26 + Math.random() * 0.08,
                jitterX: (Math.random() - 0.5) * 0.18,
                phase: Math.random() * Math.PI * 2,
                r: 2.8 + Math.random() * 1.1,
                done: false,
            });
        }
        state.zoomStream = zStream;
    }

    // 初始化所有模擬粒子
    function initSimulation() {
        const bp = [];

        // 1. 較大的不可溶雜質（記錄最大半徑 boundR，避免靠近水位或杯壁被切斷）
        for (let i = 0; i < LARGE_COUNT; i++) {
            const sides = 5 + Math.floor(Math.random() * 3);
            const verts = [];
            const baseR = 4.2 + Math.random() * 2.2;
            let maxR = 0;
            for (let s = 0; s < sides; s++) {
                const angle = (s / sides) * Math.PI * 2;
                const r = baseR * (0.74 + Math.random() * 0.38);
                if (r > maxR) maxR = r;
                verts.push({ x: Math.cos(angle) * r, y: Math.sin(angle) * r });
            }
            bp.push({
                type: "large",
                nx: 0.08 + Math.random() * 0.84,
                ny: 0.08 + Math.random() * 0.84,
                pourAt: 0.08 + Math.random() * 0.72,
                rot: Math.random() * Math.PI * 2,
                boundR: maxR + 1.8,
                verts,
                color: i % 2 === 0 ? "#8b5a2b" : "#70421c",
            });
        }

        // 2. 較小的不可溶雜質
        for (let i = 0; i < SMALL_COUNT; i++) {
            bp.push({
                type: "small",
                nx: 0.06 + Math.random() * 0.88,
                ny: 0.06 + Math.random() * 0.88,
                pourAt: 0.06 + Math.random() * 0.76,
                r: 2.2 + Math.random() * 1.1,
                phase: Math.random() * Math.PI * 2,
            });
        }

        // 3. 可溶雜質
        for (let i = 0; i < SOLUBLE_COUNT; i++) {
            bp.push({
                type: "soluble",
                nx: 0.06 + Math.random() * 0.88,
                ny: 0.06 + Math.random() * 0.88,
                bNx: 0.08 + Math.random() * 0.84,
                bNy: 0.10 + Math.random() * 0.82,
                pourAt: 0.06 + Math.random() * 0.76,
                arriveAt: 0.14 + Math.random() * 0.78,
                r: 2.3 + Math.random() * 1.0,
                phase: Math.random() * Math.PI * 2,
            });
        }

        // 4. 微生物
        for (let i = 0; i < MICROBE_COUNT; i++) {
            const a1 = Math.random() * Math.PI * 2;
            const a2 = Math.random() * Math.PI * 2;
            const spd = 0.09 + Math.random() * 0.07;
            bp.push({
                type: "microbe",
                nx: 0.14 + Math.random() * 0.72,
                ny: 0.14 + Math.random() * 0.72,
                vx: Math.cos(a1) * spd,
                vy: Math.sin(a1) * spd,
                bNx: 0.15 + Math.random() * 0.70,
                bNy: 0.16 + Math.random() * 0.70,
                bVx: Math.cos(a2) * spd,
                bVy: Math.sin(a2) * spd,
                pourAt: 0.08 + Math.random() * 0.68,
                arriveAt: 0.16 + Math.random() * 0.74,
                phase: Math.random() * Math.PI * 2,
            });
        }
        state.beakerParticles = bp;

        // 漏斗濾紙內積聚的殘渣粒子
        const res = [];
        for (let i = 0; i < 42; i++) {
            const isLarge = i < 18;
            const depth = Math.random();
            const spread = (Math.random() - 0.5) * 2 * (0.18 + depth * 0.72);
            const verts = [];
            if (isLarge) {
                const sides = 5 + Math.floor(Math.random() * 2);
                const baseR = 4.2 + Math.random() * 2.2;
                for (let s = 0; s < sides; s++) {
                    const ang = (s / sides) * Math.PI * 2;
                    const r = baseR * (0.75 + Math.random() * 0.35);
                    verts.push({ x: Math.cos(ang) * r, y: Math.sin(ang) * r });
                }
            }
            res.push({
                type: isLarge ? "large" : "small",
                appearAt: 0.10 + (i / 42) * 0.80,
                depth,
                spread,
                rot: Math.random() * Math.PI * 2,
                verts,
                color: i % 2 === 0 ? "#8b5a2b" : "#70421c",
                r: 2.2 + Math.random() * 1.1,
            });
        }
        state.residueParticles = res;

        // 漏斗水滴
        state.drops = [
            { yFrac: 0.0, active: false },
            { yFrac: 0.33, active: false },
            { yFrac: 0.66, active: false },
        ];

        // 放大鏡內穿過小孔的粒子（由頂部排隊）
        resetZoomStream();

        // 放大鏡內被小孔阻擋的不可溶雜質
        const zBlocked = [];
        for (let i = 0; i < 22; i++) {
            const isLarge = i < 9;
            const lane = i % 4;
            const layer = Math.floor(i / 4);
            const verts = [];
            const radius = isLarge ? 10.5 + Math.random() * 2.5 : 7.2 + Math.random() * 1.2;
            if (isLarge) {
                const sides = 6;
                for (let s = 0; s < sides; s++) {
                    const ang = (s / sides) * Math.PI * 2;
                    const r = radius * (0.78 + Math.random() * 0.3);
                    verts.push({ x: Math.cos(ang) * r, y: Math.sin(ang) * r });
                }
            }
            zBlocked.push({
                type: isLarge ? "large" : "small",
                lane,
                offsetX: (Math.random() - 0.5) * 26,
                stackLevel: layer,
                appearAt: 0.08 + (i / 22) * 0.80,
                radius,
                verts,
                rot: Math.random() * Math.PI * 2,
                color: i % 2 === 0 ? "#8b5a2b" : "#70421c",
                phase: Math.random() * Math.PI * 2,
            });
        }
        state.zoomBlocked = zBlocked;
    }

    // 更新模擬狀態
    function update(dt, clock) {
        if (state.isPlaying) {
            state.progress += dt * 0.085;
            if (state.progress >= 1) {
                state.progress = 1;
                state.isPlaying = false;
            }
            ui.progSlider.value = Math.round(state.progress * 100);
            ui.progDisplay.textContent = Math.round(state.progress * 100) + "%";
            syncControlsUI();
        }

        // 微生物自主游動
        for (const p of state.beakerParticles) {
            if (p.type !== "microbe") continue;
            p.nx += p.vx * dt;
            p.ny += p.vy * dt;
            if (Math.random() < 0.03) {
                const turn = (Math.random() - 0.5) * 1.1;
                const c = Math.cos(turn), s = Math.sin(turn);
                const nvx = p.vx * c - p.vy * s;
                const nvy = p.vx * s + p.vy * c;
                p.vx = nvx; p.vy = nvy;
            }
            if (p.nx < 0.08) { p.nx = 0.08; p.vx = Math.abs(p.vx); }
            if (p.nx > 0.92) { p.nx = 0.92; p.vx = -Math.abs(p.vx); }
            if (p.ny < 0.08) { p.ny = 0.08; p.vy = Math.abs(p.vy); }
            if (p.ny > 0.92) { p.ny = 0.92; p.vy = -Math.abs(p.vy); }

            p.bNx += p.bVx * dt;
            p.bNy += p.bVy * dt;
            if (Math.random() < 0.03) {
                const turn = (Math.random() - 0.5) * 1.1;
                const c = Math.cos(turn), s = Math.sin(turn);
                const nvx = p.bVx * c - p.bVy * s;
                const nvy = p.bVx * s + p.bVy * c;
                p.bVx = nvx; p.bVy = nvy;
            }
            if (p.bNx < 0.12) { p.bNx = 0.12; p.bVx = Math.abs(p.bVx); }
            if (p.bNx > 0.88) { p.bNx = 0.88; p.bVx = -Math.abs(p.bVx); }
            if (p.bNy < 0.14) { p.bNy = 0.14; p.bVy = Math.abs(p.bVy); }
            if (p.bNy > 0.86) { p.bNy = 0.86; p.bVy = -Math.abs(p.bVy); }
        }

        // 漏斗滴水
        const isFiltering = state.progress > 0.08 && state.progress < 0.97;
        const flowSpeed = state.isPlaying ? 1.15 : isFiltering ? 0.35 : 0;
        for (const d of state.drops) {
            d.active = isFiltering;
            if (isFiltering) {
                d.yFrac = (d.yFrac + dt * flowSpeed) % 1;
            }
        }

        // 放大鏡內動態微粒（與上層水位同步：收水時隨液面下降穿過小孔，絕不出現在無水空氣中）
        if (state.progress > 0.04) {
            const upperWaterFrac = getMagnifierUpperWaterFrac(state.progress);
            const minAllowedYNorm = lerp(0.50, 0.0, upperWaterFrac);
            const streamFactor = state.progress < 0.94 ? (state.isPlaying ? 1 : 0.45) : 0.85;

            for (const z of state.zoomStream) {
                if (z.done) continue;

                if (state.progress < 0.94) {
                    z.yNorm += dt * z.speed * streamFactor;

                    // 隨上層水位下降同步推進，確保已進入視野的粒子留在水層內
                    if (z.yNorm >= 0 && z.yNorm < minAllowedYNorm) {
                        z.yNorm = minAllowedYNorm;
                    }

                    if (z.yNorm > 1.04) {
                        if (state.progress < 0.72) {
                            z.yNorm = -0.04;
                        } else {
                            // 開始收水後不再從頂部生成新粒子
                            z.done = true;
                        }
                    }
                } else {
                    // 上方泥水已排清：未進入視野的粒子不再落下，已濾過的留在下層濾液中
                    if (z.yNorm < 0) {
                        z.done = true;
                    } else if (z.yNorm < 0.62) {
                        z.yNorm = 0.62 + (z.phase / (Math.PI * 2)) * 0.28;
                    } else {
                        z.yNorm = clamp(z.yNorm + Math.sin(clock * 2 + z.phase) * dt * 0.06, 0.62, 0.94);
                    }
                }
            }
        }

        updateStatusAndTips();
    }

    /**
     * 繪製傾倒中的原泥水燒杯（燒杯 A）
     * 根據即時傾角與水平液面 surfaceY 動態映射粒子座標至「水體內部安全區」，
     * 讓雜質自然聚向剩餘水體，絕不會在液面邊緣被裁切斷開。
     */
    function drawSourceBeakerBySpout(ctx, spoutX, spoutY, w, h, angle, fillRatio, clock) {
        const microView = window.WaterApp.state.microView;
        const innerPad = 6;
        const spoutLocalX = w + 5;
        const spoutLocalY = 4;

        ctx.save();
        ctx.translate(spoutX, spoutY);
        ctx.rotate(angle);
        ctx.translate(-spoutLocalX, -spoutLocalY);

        const cxL = w / 2;
        const cyL = h / 2;
        const sinA = Math.sin(angle);
        const cosA = Math.cos(angle);
        const spoutWorldDy = (spoutLocalX - cxL) * sinA + (spoutLocalY - cyL) * cosA;

        if (fillRatio > 0.025) {
            const rawSurfaceY = lerp(h * 0.44, -h * 0.32, fillRatio);
            const surfaceY = Math.max(spoutWorldDy - 2, rawSurfaceY);

            ctx.save();
            // 1. 裁切於燒杯玻璃內壁
            ctx.beginPath();
            ctx.roundRect(innerPad, 9, w - innerPad * 2, h - 16, [2, 2, 8, 8]);
            ctx.clip();

            // 2. 轉至世界水平座標，繪製水平液體與液面高光
            ctx.save();
            ctx.translate(cxL, cyL);
            ctx.rotate(-angle);

            ctx.beginPath();
            ctx.rect(-w * 1.4, surfaceY, w * 2.8, h * 2.2);
            ctx.clip();

            if (microView) {
                const g = ctx.createLinearGradient(0, surfaceY, 0, surfaceY + h);
                g.addColorStop(0, "rgba(56, 189, 248, 0.25)");
                g.addColorStop(1, "rgba(14, 116, 144, 0.38)");
                ctx.fillStyle = g;
            } else {
                const g = ctx.createLinearGradient(0, surfaceY, 0, surfaceY + h);
                g.addColorStop(0, "rgba(182, 148, 92, 0.85)");
                g.addColorStop(1, "rgba(148, 112, 62, 0.93)");
                ctx.fillStyle = g;
            }
            ctx.fillRect(-w * 1.4, surfaceY, w * 2.8, h * 2.2);

            // 水平液面高光線
            ctx.beginPath();
            ctx.moveTo(-w * 1.4, surfaceY + 1);
            ctx.lineTo(w * 1.4, surfaceY + 1);
            ctx.strokeStyle = microView ? "rgba(125, 211, 252, 0.78)" : "rgba(255, 255, 255, 0.7)";
            ctx.lineWidth = 1.8;
            ctx.stroke();

            // 3. 轉回燒杯局部座標，按即時水位安全邊界繪製完整粒子（絕不被水面切開）
            ctx.rotate(angle);
            ctx.translate(-cxL, -cyL);

            for (const p of state.beakerParticles) {
                if (state.progress >= p.pourAt) continue;
                if (!microView && (p.type === "soluble" || p.type === "microbe")) continue;

                // 依粒子實際大小預留與液面及杯壁的安全邊距
                const boundR =
                    p.type === "large"
                        ? p.boundR
                        : p.type === "microbe"
                            ? 10.5
                            : p.r + 1.8;

                const maxLocalY = h - 7 - boundR;
                const dyMax = maxLocalY - cyL;
                const rightBound = w - innerPad - boundR;
                let leftBound = innerPad + boundR;

                if (sinA > 0.001) {
                    const minValidPx = cxL + (surfaceY + boundR - dyMax * cosA) / sinA;
                    leftBound = Math.max(leftBound, minValidPx);
                }

                // 若剩餘水體已窄於粒子完整尺寸，則不強行擠入或裁切
                if (leftBound >= rightBound) continue;

                const px = lerp(leftBound, rightBound, p.nx);
                const surfaceLocalY = cyL + (surfaceY + boundR - (px - cxL) * sinA) / cosA;
                const minLocalY = Math.max(10 + boundR, surfaceLocalY);
                if (minLocalY > maxLocalY) continue;

                const py = lerp(minLocalY, maxLocalY, p.ny);

                if (p.type === "large") {
                    draw.largeParticle(ctx, px, py, p.verts, p.rot, p.color, microView);
                } else if (p.type === "small") {
                    draw.smallParticle(ctx, px, py, p.r, microView);
                } else if (p.type === "soluble") {
                    draw.solubleParticle(ctx, px, py, p.r, clock, p.phase);
                } else if (p.type === "microbe") {
                    ctx.save();
                    ctx.translate(px, py);
                    ctx.scale(0.72, 0.72);
                    draw.microbe(ctx, 0, 0, Math.atan2(p.vy, p.vx), clock, p.phase, false);
                    ctx.restore();
                }
            }

            ctx.restore();
            ctx.restore();
        }

        draw.beakerGlass(ctx, w, h, microView);
        ctx.restore();
    }

    // 繪製下方接收濾液燒杯（燒杯 B）
    function drawFiltrateBeaker(ctx, x, y, w, h, fillRatio, clock) {
        const microView = window.WaterApp.state.microView;
        const showEnglish = window.WaterApp.state.showEnglish;
        const innerPad = 7;
        const liquidMaxH = h - 18;
        const liquidH = Math.max(0, liquidMaxH * fillRatio);
        const liquidTop = h - 7 - liquidH;
        const liquidBottom = h - 7;

        ctx.save();
        ctx.translate(x, y);

        if (liquidH > 1.5) {
            ctx.save();
            ctx.beginPath();
            ctx.roundRect(innerPad, liquidTop, w - innerPad * 2, liquidH, [2, 2, 10, 10]);
            ctx.clip();

            if (microView) {
                const g = ctx.createLinearGradient(0, liquidTop, 0, liquidBottom);
                g.addColorStop(0, "rgba(56, 189, 248, 0.24)");
                g.addColorStop(1, "rgba(14, 116, 144, 0.36)");
                ctx.fillStyle = g;
                ctx.fillRect(innerPad, liquidTop, w - innerPad * 2, liquidH);
            } else {
                const g = ctx.createLinearGradient(0, liquidTop, 0, liquidBottom);
                g.addColorStop(0, "rgba(186, 230, 253, 0.56)");
                g.addColorStop(1, "rgba(125, 211, 252, 0.68)");
                ctx.fillStyle = g;
                ctx.fillRect(innerPad, liquidTop, w - innerPad * 2, liquidH);

                if (state.progress >= 0.85) {
                    const shimmer = 0.45 + 0.35 * Math.sin(clock * 3.5);
                    ctx.strokeStyle = `rgba(255, 255, 255, ${shimmer.toFixed(2)})`;
                    ctx.lineWidth = 1.6;
                    const sx = w * 0.32;
                    const sy = liquidTop + liquidH * 0.42;
                    ctx.beginPath();
                    ctx.moveTo(sx - 5, sy); ctx.lineTo(sx + 5, sy);
                    ctx.moveTo(sx, sy - 5); ctx.lineTo(sx, sy + 5);
                    ctx.stroke();
                }
            }

            if (microView) {
                for (const p of state.beakerParticles) {
                    if (p.type !== "soluble" && p.type !== "microbe") continue;
                    if (state.progress < p.arriveAt) continue;
                    const px = innerPad + p.bNx * (w - innerPad * 2);
                    const py = liquidTop + p.bNy * liquidH;
                    if (p.type === "soluble") {
                        draw.solubleParticle(ctx, px, py, p.r, clock, p.phase);
                    } else {
                        draw.microbe(ctx, px, py, Math.atan2(p.bVy, p.bVx), clock, p.phase, false);
                    }
                }
            }

            ctx.beginPath();
            ctx.moveTo(innerPad, liquidTop + 1);
            ctx.lineTo(w - innerPad, liquidTop + 1);
            ctx.strokeStyle = microView ? "rgba(125, 211, 252, 0.8)" : "rgba(255, 255, 255, 0.85)";
            ctx.lineWidth = 2;
            ctx.stroke();

            ctx.restore();
        }

        draw.beakerGlass(ctx, w, h, microView);
        ctx.restore();

        ctx.save();
        ctx.textAlign = "center";
        ctx.fillStyle = microView ? "#e2e8f0" : "#1e293b";
        ctx.font = "700 13.5px 'PingFang HK', 'Microsoft JhengHei', sans-serif";
        ctx.fillText(
            state.progress >= 0.15 ? "燒杯 B：濾液（清澈）" : "燒杯 B：接收濾液",
            x + w / 2,
            y + h + 21
        );
        if (showEnglish) {
            ctx.fillStyle = microView ? "#94a3b8" : "#64748b";
            ctx.font = "500 11.5px sans-serif";
            ctx.fillText("Filtrate", x + w / 2, y + h + 37);
        }
        ctx.restore();
    }

    // 繪製右側「濾紙橫切面微觀放大鏡」
    function drawPoreMagnifier(ctx, boxX, boxY, boxW, boxH, anchorX, anchorY, clock) {
        const showEnglish = window.WaterApp.state.showEnglish;

        ctx.save();
        ctx.strokeStyle = "rgba(14, 165, 233, 0.72)";
        ctx.lineWidth = 1.6;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(anchorX, anchorY);
        ctx.lineTo(boxX, boxY + 34);
        ctx.moveTo(anchorX, anchorY);
        ctx.lineTo(boxX, boxY + boxH - 22);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(anchorX, anchorY, 8, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(56, 189, 248, 0.25)";
        ctx.fill();
        ctx.strokeStyle = "#0ea5e9";
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();

        ctx.save();
        ctx.beginPath();
        ctx.roundRect(boxX, boxY, boxW, boxH, 14);
        const bgGrad = ctx.createLinearGradient(boxX, boxY, boxX, boxY + boxH);
        bgGrad.addColorStop(0, "#0f172a");
        bgGrad.addColorStop(1, "#1e293b");
        ctx.fillStyle = bgGrad;
        ctx.fill();
        ctx.strokeStyle = "#38bdf8";
        ctx.lineWidth = 2.2;
        ctx.stroke();

        const headerH = 38;
        ctx.beginPath();
        ctx.roundRect(boxX, boxY, boxW, headerH, [14, 14, 0, 0]);
        ctx.fillStyle = "rgba(14, 116, 144, 0.42)";
        ctx.fill();
        ctx.fillStyle = "#e0f2fe";
        ctx.font = "700 13px 'PingFang HK', 'Microsoft JhengHei', sans-serif";
        ctx.textAlign = "left";
        ctx.fillText(
            showEnglish ? "🔍 濾紙微觀放大鏡 (Tiny Pores)" : "🔍 濾紙微觀放大鏡（橫切面）",
            boxX + 12,
            boxY + 24
        );

        const inX = boxX + 6;
        const inY = boxY + headerH + 2;
        const inW = boxW - 12;
        const inH = boxH - headerH - 8;

        ctx.beginPath();
        ctx.roundRect(inX, inY, inW, inH, [0, 0, 10, 10]);
        ctx.clip();

        const barrierY = inY + inH * 0.50;
        const barrierH = 26;
        const poreWidth = 12;
        const numPores = 4;
        const segmentW = (inW - numPores * poreWidth) / (numPores + 1);

        const poreCenters = [];
        for (let i = 0; i < numPores; i++) {
            poreCenters.push(inX + segmentW * (i + 1) + poreWidth * i + poreWidth / 2);
        }

        const upperWaterFrac = getMagnifierUpperWaterFrac(state.progress);
        const upperWaterTopY = lerp(barrierY, inY, upperWaterFrac);

        if (state.progress > 0.04) {
            const flowAlpha = upperWaterFrac > 0.02 ? 0.24 : 0.12;
            ctx.fillStyle = `rgba(56, 189, 248, ${flowAlpha})`;
            if (upperWaterFrac > 0.01) {
                ctx.fillRect(inX, upperWaterTopY, inW, barrierY - upperWaterTopY);
                if (upperWaterFrac < 0.99) {
                    ctx.beginPath();
                    ctx.moveTo(inX, upperWaterTopY);
                    ctx.lineTo(inX + inW, upperWaterTopY);
                    ctx.strokeStyle = "rgba(125, 211, 252, 0.72)";
                    ctx.lineWidth = 1.5;
                    ctx.stroke();
                }
            }
            for (const pc of poreCenters) {
                if (upperWaterFrac > 0.01) {
                    ctx.fillStyle = `rgba(56, 189, 248, ${flowAlpha})`;
                    ctx.fillRect(pc - poreWidth / 2, barrierY, poreWidth, barrierH);
                    const dashOff = (clock * 38) % 14;
                    ctx.strokeStyle = "rgba(125, 211, 252, 0.55)";
                    ctx.lineWidth = 1.4;
                    ctx.setLineDash([4, 10]);
                    ctx.lineDashOffset = -dashOff;
                    ctx.beginPath();
                    ctx.moveTo(pc, Math.max(inY + 12, upperWaterTopY + 4));
                    ctx.lineTo(pc, inY + inH - 12);
                    ctx.stroke();
                    ctx.setLineDash([]);
                }
            }
            const bottomWaterH = (inH - (barrierY + barrierH - inY)) * clamp(state.progress * 1.15, 0.2, 1);
            ctx.fillStyle = "rgba(56, 189, 248, 0.22)";
            ctx.fillRect(inX, inY + inH - bottomWaterH, inW, bottomWaterH);
        }

        for (let i = 0; i <= numPores; i++) {
            const fx = inX + i * (segmentW + poreWidth);
            ctx.save();
            ctx.beginPath();
            ctx.roundRect(fx, barrierY, segmentW, barrierH, 6);
            ctx.fillStyle = "#e2e8f0";
            ctx.fill();
            ctx.strokeStyle = "#94a3b8";
            ctx.lineWidth = 1.4;
            ctx.stroke();
            ctx.restore();
        }

        ctx.fillStyle = "#7dd3fc";
        ctx.font = "700 11.5px 'PingFang HK', 'Microsoft JhengHei', sans-serif";
        ctx.textAlign = "right";
        ctx.fillText("← 濾紙有很多微細小孔", inX + inW - 6, barrierY + barrierH + 16);
        if (showEnglish) {
            ctx.fillStyle = "rgba(186, 230, 253, 0.8)";
            ctx.font = "500 10px sans-serif";
            ctx.fillText("Tiny pores in filter paper", inX + inW - 6, barrierY + barrierH + 29);
        }

        if (state.progress > 0.06) {
            for (const b of state.zoomBlocked) {
                if (state.progress < b.appearAt) continue;
                const arriveProg = clamp((state.progress - b.appearAt) / 0.14, 0, 1);
                const pc = poreCenters[b.lane];
                const targetX = clamp(pc + b.offsetX, inX + b.radius + 4, inX + inW - b.radius - 4);
                const targetY = barrierY - b.radius - 1 - b.stackLevel * (b.type === "large" ? 13 : 9);
                const curY = lerp(inY + 8, targetY, easeOutQuad(arriveProg));
                const wobble = arriveProg >= 1 && upperWaterFrac > 0.05 ? Math.sin(clock * 6 + b.phase) * 0.9 : 0;

                if (b.type === "large") {
                    draw.largeParticle(ctx, targetX, curY + wobble, b.verts, b.rot, b.color, true);
                } else {
                    draw.smallParticle(ctx, targetX, curY + wobble, b.radius, true);
                }
            }
        }

        // 繪製由上而下穿過小孔的可溶雜質與微生物（只繪製未結束且位於水層內的粒子）
        if (state.progress > 0.04) {
            for (const z of state.zoomStream) {
                if (z.done || z.yNorm < 0 || z.yNorm > 1) continue;
                const pc = poreCenters[z.lane];
                const yPx = inY + 10 + z.yNorm * (inH - 20);
                // 若已無上層水，確保不繪製任何高於濾紙頂部的粒子
                if (upperWaterFrac <= 0.01 && yPx < barrierY) continue;

                const distToBarrier = Math.abs(yPx - (barrierY + barrierH / 2));
                const alignFactor = clamp(distToBarrier / 46, 0, 1);
                const xPx = pc + z.jitterX * inW * 0.35 * alignFactor + Math.sin(clock * 3 + z.phase) * 2 * alignFactor;

                if (z.type === "soluble") {
                    draw.solubleParticle(ctx, xPx, yPx, z.r, clock, z.phase);
                } else {
                    const heading =
                        state.progress >= 0.94 && z.yNorm >= 0.62
                            ? Math.sin(clock * 1.8 + z.phase) * 0.8
                            : Math.PI / 2 + Math.sin(clock * 5 + z.phase) * 0.18 * alignFactor;
                    ctx.save();
                    ctx.translate(xPx, yPx);
                    ctx.scale(0.82, 0.82);
                    draw.microbe(ctx, 0, 0, heading, clock, z.phase, false);
                    ctx.restore();
                }
            }
        } else {
            ctx.fillStyle = "rgba(226, 232, 240, 0.85)";
            ctx.font = "600 12.5px 'PingFang HK', 'Microsoft JhengHei', sans-serif";
            ctx.textAlign = "center";
            ctx.fillText("按下「開始過濾」觀察雜質如何", inX + inW / 2, inY + 46);
            ctx.fillText("被濾紙小孔阻擋或穿過小孔！", inX + inW / 2, inY + 66);
        }

        ctx.fillStyle = "rgba(253, 224, 71, 0.92)";
        ctx.font = "700 11.5px 'PingFang HK', 'Microsoft JhengHei', sans-serif";
        ctx.textAlign = "left";
        ctx.fillText("▲ 上層：殘渣（大、小不可溶雜質被擋）", inX + 8, inY + 18);

        ctx.fillStyle = "rgba(134, 239, 172, 0.95)";
        ctx.fillText("▼ 下層：濾液（食鹽與微生物穿過小孔）", inX + 8, inY + inH - 10);

        ctx.restore();
    }

    // 主畫布繪製
    function render(ctx, W, H, clock) {
        const microView = window.WaterApp.state.microView;
        const showEnglish = window.WaterApp.state.showEnglish;

        const tableY = H * 0.84;
        ctx.fillStyle = microView ? "rgba(0,0,0,0.28)" : "rgba(15,23,42,0.08)";
        ctx.fillRect(0, tableY, W, 3);

        const compact = W < 620;
        const showMag = state.showMagnifier && !compact;
        const funnelCx = showMag ? W * 0.30 : W * 0.50;

        const b2W = 122;
        const b2H = 126;
        const b2X = funnelCx - b2W / 2;
        const b2Y = tableY - b2H + 4;

        const funnelTopY = 152;
        const funnelRimR = 46;
        const funnelNeckY = 218;
        const funnelStemBottomY = 264;

        const spoutX = funnelCx - 36;
        const spoutY = 100;
        const pourActive = state.progress > 0.02 && state.progress < 0.88;
        const tiltFactor =
            state.progress < 0.08
                ? smoothstep(state.progress / 0.08)
                : state.progress <= 0.84
                    ? 1
                    : 1 - smoothstep((state.progress - 0.84) / 0.12);
        const sourceAngle = lerp(0.08, 0.72, tiltFactor);
        const sourceFill = clamp(0.82 * (1 - clamp(state.progress / 0.86, 0, 1)), 0.03, 0.82);

        const funnelFill =
            state.progress < 0.18
                ? smoothstep(state.progress / 0.18) * 0.62
                : state.progress <= 0.78
                    ? 0.62
                    : 0.62 * (1 - smoothstep((state.progress - 0.78) / 0.20));

        const filtrateFill = clamp((state.progress - 0.10) / 0.88, 0, 1) * 0.74;

        const rodContactX = spoutX + 3;
        const rodContactY = spoutY + 2;
        const rodBotX = funnelCx - 4;
        const rodBotY = funnelTopY + 34;
        const rdx = rodBotX - rodContactX;
        const rdy = rodBotY - rodContactY;
        const rodTopX = rodContactX - rdx * 0.20;
        const rodTopY = rodContactY - rdy * 0.20;

        drawFiltrateBeaker(ctx, b2X, b2Y, b2W, b2H, filtrateFill, clock);

        const liquidBTopY = b2Y + b2H - 7 - (b2H - 18) * filtrateFill;
        for (const d of state.drops) {
            if (!d.active) continue;
            const dy = lerp(funnelStemBottomY + 4, Math.max(funnelStemBottomY + 14, liquidBTopY), d.yFrac);
            ctx.save();
            ctx.beginPath();
            ctx.moveTo(funnelCx, dy - 7);
            ctx.quadraticCurveTo(funnelCx + 4.5, dy + 2, funnelCx, dy + 5);
            ctx.quadraticCurveTo(funnelCx - 4.5, dy + 2, funnelCx, dy - 7);
            ctx.fillStyle = microView ? "rgba(56, 189, 248, 0.9)" : "rgba(125, 211, 252, 0.92)";
            ctx.fill();
            ctx.restore();
        }

        ctx.save();
        ctx.beginPath();
        ctx.moveTo(funnelCx - funnelRimR + 5, funnelTopY - 4);
        ctx.lineTo(funnelCx + funnelRimR - 5, funnelTopY - 4);
        ctx.lineTo(funnelCx, funnelNeckY - 2);
        ctx.closePath();
        ctx.fillStyle = microView ? "#cbd5e1" : "#ffffff";
        ctx.fill();
        ctx.strokeStyle = "#94a3b8";
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.save();
        ctx.beginPath();
        ctx.moveTo(funnelCx - funnelRimR + 7, funnelTopY - 2);
        ctx.lineTo(funnelCx + funnelRimR - 7, funnelTopY - 2);
        ctx.lineTo(funnelCx, funnelNeckY - 3);
        ctx.closePath();
        ctx.clip();

        if (funnelFill > 0.01) {
            const poolTopY = lerp(funnelNeckY - 4, funnelTopY + 12, funnelFill);
            ctx.fillStyle = microView ? "rgba(56, 189, 248, 0.34)" : "rgba(176, 140, 84, 0.85)";
            ctx.fillRect(funnelCx - funnelRimR, poolTopY, funnelRimR * 2, funnelNeckY - poolTopY + 4);
        }

        const resRatio = clamp((state.progress - 0.08) / 0.82, 0, 1);
        if (resRatio > 0.02) {
            const resTopY = lerp(funnelNeckY - 5, funnelNeckY - 32, resRatio);
            const resGrad = ctx.createLinearGradient(0, resTopY, 0, funnelNeckY);
            resGrad.addColorStop(0, "rgba(164, 118, 62, 0.88)");
            resGrad.addColorStop(1, "#6b4423");
            ctx.fillStyle = resGrad;
            ctx.fillRect(funnelCx - funnelRimR, resTopY, funnelRimR * 2, funnelNeckY - resTopY + 2);

            for (const r of state.residueParticles) {
                if (state.progress < r.appearAt) continue;
                const py = lerp(funnelNeckY - 7, funnelNeckY - 30, r.depth * resRatio);
                const halfW = ((funnelNeckY - py) / (funnelNeckY - funnelTopY)) * (funnelRimR - 8);
                const px = funnelCx + r.spread * halfW * 0.78;
                if (r.type === "large") {
                    draw.largeParticle(ctx, px, py, r.verts, r.rot, r.color, microView);
                } else {
                    draw.smallParticle(ctx, px, py, r.r, microView);
                }
            }
        }
        ctx.restore();

        ctx.beginPath();
        ctx.moveTo(funnelCx - funnelRimR, funnelTopY);
        ctx.lineTo(funnelCx - 6, funnelNeckY);
        ctx.lineTo(funnelCx - 6, funnelStemBottomY);
        ctx.moveTo(funnelCx + funnelRimR, funnelTopY);
        ctx.lineTo(funnelCx + 6, funnelNeckY);
        ctx.lineTo(funnelCx + 6, funnelStemBottomY - 8);
        ctx.lineTo(funnelCx - 6, funnelStemBottomY);
        ctx.strokeStyle = microView ? "#94a3b8" : "#475569";
        ctx.lineWidth = 2.6;
        ctx.lineJoin = "round";
        ctx.stroke();

        ctx.beginPath();
        ctx.ellipse(funnelCx, funnelTopY, funnelRimR, 6, 0, 0, Math.PI * 2);
        ctx.strokeStyle = microView ? "rgba(148,163,184,0.65)" : "rgba(71,85,105,0.5)";
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.restore();

        if (pourActive) {
            ctx.save();
            ctx.beginPath();
            ctx.moveTo(spoutX, spoutY + 1);
            ctx.lineTo(rodContactX + 1, rodContactY + 2);
            ctx.lineTo(rodBotX + 2, rodBotY);
            ctx.strokeStyle = microView ? "rgba(56, 189, 248, 0.78)" : "rgba(176, 140, 84, 0.88)";
            ctx.lineWidth = 5.5;
            ctx.lineCap = "round";
            ctx.lineJoin = "round";
            ctx.stroke();
            ctx.restore();
        }

        ctx.save();
        ctx.beginPath();
        ctx.moveTo(rodTopX, rodTopY);
        ctx.lineTo(rodBotX, rodBotY);
        ctx.strokeStyle = microView ? "#bae6fd" : "#94a3b8";
        ctx.lineWidth = 4;
        ctx.lineCap = "round";
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(rodTopX + 1, rodTopY);
        ctx.lineTo(rodBotX + 1, rodBotY);
        ctx.strokeStyle = "rgba(255,255,255,0.75)";
        ctx.lineWidth = 1.3;
        ctx.stroke();
        ctx.restore();

        drawSourceBeakerBySpout(ctx, spoutX, spoutY, 76, 86, sourceAngle, sourceFill, clock);

        ctx.save();
        const labelColor = microView ? "#e2e8f0" : "#334155";
        const subColor = microView ? "#94a3b8" : "#64748b";

        ctx.textAlign = "left";
        ctx.font = "700 12px 'PingFang HK', 'Microsoft JhengHei', sans-serif";
        ctx.fillStyle = labelColor;
        ctx.fillText("玻璃棒（引流）", rodContactX + 16, rodContactY + 16);
        if (showEnglish) {
            ctx.fillStyle = subColor;
            ctx.font = "500 10.5px sans-serif";
            ctx.fillText("Glass rod", rodContactX + 16, rodContactY + 30);
        }

        const leftTagX = funnelCx - 66;
        const leftTagY = 204;
        ctx.strokeStyle = microView ? "rgba(148,163,184,0.55)" : "rgba(100,116,139,0.5)";
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(leftTagX + 4, leftTagY - 4);
        ctx.lineTo(funnelCx - 16, 198);
        ctx.stroke();

        ctx.textAlign = "right";
        ctx.font = "700 12px 'PingFang HK', 'Microsoft JhengHei', sans-serif";
        ctx.fillStyle = state.progress >= 0.2 ? (microView ? "#fde68a" : "#92400e") : labelColor;
        ctx.fillText(state.progress >= 0.2 ? "濾紙與殘渣" : "濾紙與漏斗", leftTagX, leftTagY);
        if (showEnglish) {
            ctx.fillStyle = subColor;
            ctx.font = "500 10.5px sans-serif";
            ctx.fillText(state.progress >= 0.2 ? "Filter paper & Residue" : "Filter paper & Funnel", leftTagX, leftTagY + 14);
        }
        ctx.restore();

        if (showMag) {
            const magW = Math.min(315, W * 0.42);
            const magH = H - 56;
            const magX = W - magW - 14;
            const magY = 28;
            drawPoreMagnifier(ctx, magX, magY, magW, magH, funnelCx + 18, 192, clock);
        }
    }

    // 更新右側雜質檢查表、迷思挑戰卡片與右上角實驗引導
    function updateStatusAndTips() {
        const p = state.progress;
        const microView = window.WaterApp.state.microView;

        if (p < 0.05) {
            ui.stLarge.innerHTML = '<span class="pill pill-wait">尚未過濾</span>';
            ui.stSmall.innerHTML = '<span class="pill pill-wait">尚未過濾</span>';
            ui.stSoluble.innerHTML = '<span class="pill pill-wait">尚未過濾</span>';
            ui.stMicrobe.innerHTML = '<span class="pill pill-wait">尚未過濾</span>';
        } else if (p < 0.96) {
            ui.stLarge.innerHTML = '<span class="pill pill-yes">✓ 被小孔阻擋（殘渣）</span>';
            ui.stSmall.innerHTML = '<span class="pill pill-yes">✓ 被小孔阻擋（殘渣）</span>';
            ui.stSoluble.innerHTML = '<span class="pill pill-no">✗ 正穿過小孔進濾液</span>';
            ui.stMicrobe.innerHTML = '<span class="pill pill-no">✗ 正穿過小孔進濾液</span>';
        } else {
            ui.stLarge.innerHTML = '<span class="pill pill-yes">✓ 已移除（留在殘渣）</span>';
            ui.stSmall.innerHTML = '<span class="pill pill-yes">✓ 已移除（留在殘渣）</span>';
            ui.stSoluble.innerHTML = '<span class="pill pill-no">✗ 無法移除（在濾液中）</span>';
            ui.stMicrobe.innerHTML = '<span class="pill pill-no">✗ 無法移除（在濾液中）</span>';
        }

        const showQuiz = p >= 0.95;
        ui.quizCard.style.display = showQuiz ? "block" : "none";
        if (showQuiz) {
            renderQuizFeedback();
        }

        if (p < 0.05) {
            setTip(
                "<strong>💡 過濾法實驗引導</strong>" +
                "先按<strong>「🔎 觀察濾紙小孔」</strong>認識濾紙表面放大後的結構，再按「開始過濾」，留意右側放大鏡如何分離 4 種雜質！"
            );
        } else if (p < 0.95) {
            setTip(
                "<strong>🔍 正在過濾：留意玻璃棒與濾紙小孔</strong>" +
                "泥水沿玻璃棒順暢流入漏斗（防濺）；濾紙上的微細小孔阻擋了<strong>較大與較小的不可溶雜質</strong>，留在紙上形成<strong>殘渣</strong>。",
                "blue"
            );
        } else if (microView) {
            setTip(
                "<strong>🔬 破除迷思：清澈的水 ≠ 純水！</strong>" +
                "開啟顯微透視鏡後可見，清澈的濾液仍充滿<strong>可溶雜質</strong>與游動中的<strong>微生物</strong>，因它們比濾紙小孔更細小！因此濾液<strong>不可直接飲用</strong>。",
                "teal"
            );
        } else {
            setTip(
                "<strong>🤔 過濾完成！看看下方燒杯 B 的濾液</strong>" +
                "肉眼所見，濾液已經變得<strong>完全清澈透明</strong>！請先回答左方的「迷思大挑戰」，再開啟<strong>「🔬 顯微透視鏡」</strong>驗證你的答案！",
                "blue"
            );
        }
    }

    function renderQuizFeedback() {
        const microView = window.WaterApp.state.microView;
        ui.quizBtnYes.classList.toggle("selected-wrong", state.quizAnswer === "yes");
        ui.quizBtnNo.classList.toggle("selected-right", state.quizAnswer === "no");

        if (!state.quizAnswer) {
            ui.quizFeedback.style.display = "none";
            return;
        }

        ui.quizFeedback.style.display = "block";
        if (state.quizAnswer === "yes") {
            ui.quizFeedback.className = "quiz-feedback wrong";
            ui.quizFeedback.innerHTML = microView
                ? "<strong>❌ 再仔細看看顯微畫面！</strong>雖然肉眼看很清澈，但顯微透視鏡顯示濾液中仍有大量<strong>可溶雜質</strong>和<strong>微生物（細菌）</strong>，直接飲用可能會引致腸胃不適！"
                : '<strong>⚠️ 這是很常見的迷思！</strong>水看起來清澈，只代表「不可溶雜質」已被移除。試按下按鈕開啟顯微透視鏡，看看清澈的濾液裡隱藏着甚麼？ <button type="button" id="m2OpenMicroBtn" class="mini-action-btn">🔬 開啟顯微透視鏡檢查</button>';
        } else {
            ui.quizFeedback.className = "quiz-feedback right";
            ui.quizFeedback.innerHTML = microView
                ? "<strong>✅ 答對了！科學判斷非常準確！</strong>從顯微透視鏡可見，體積比濾紙小孔更小的<strong>可溶雜質</strong>與<strong>微生物</strong>都穿過了濾紙進入濾液，所以濾液仍不能直接飲用。"
                : '<strong>✅ 答對了！清澈的水不等於可以安全飲用。</strong>點擊按鈕開啟顯微透視鏡，親自找出躲在清澈濾液中的兩種雜質吧！ <button type="button" id="m2OpenMicroBtn" class="mini-action-btn">🔬 開啟顯微透視鏡驗證</button>';
        }

        const openBtn = document.getElementById("m2OpenMicroBtn");
        if (openBtn) {
            openBtn.addEventListener("click", () => {
                if (!window.WaterApp.state.microView) {
                    window.WaterApp.dom.microToggle.click();
                }
            });
        }
    }

    function syncControlsUI() {
        ui.playBtn.innerHTML = state.isPlaying
            ? '⏸ 暫停過濾 <span class="en">Pause</span>'
            : state.progress >= 1
                ? '🔁 重新播放 <span class="en">Replay</span>'
                : '▶ 開始過濾 <span class="en">Start</span>';

        ui.magBtn.innerHTML = state.showMagnifier
            ? '🔍 橫切面放大鏡：開 <span class="en">Zoom On</span>'
            : '🔍 橫切面放大鏡：關 <span class="en">Zoom Off</span>';
    }

    function buildFlatFilterPaperSVG() {
        return `
      <svg viewBox="0 0 680 300" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="放平的圓形濾紙與放大微細小孔對照圖">
        <defs>
          <radialGradient id="paperGrad" cx="42%" cy="38%" r="65%">
            <stop offset="0%" stop-color="#ffffff"/>
            <stop offset="100%" stop-color="#e2e8f0"/>
          </radialGradient>
          <linearGradient id="zoomBg" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#0f172a"/>
            <stop offset="100%" stop-color="#1e293b"/>
          </linearGradient>
          <clipPath id="zoomCircleClip">
            <circle cx="430" cy="148" r="106"/>
          </clipPath>
        </defs>

        <text x="128" y="28" text-anchor="middle" font-size="14" font-weight="700" fill="#1e293b">
          ① 放平的濾紙（肉眼所見）
        </text>
        <circle cx="128" cy="148" r="88" fill="url(#paperGrad)" stroke="#94a3b8" stroke-width="2"/>
        <line x1="40" y1="148" x2="216" y2="148" stroke="#cbd5e1" stroke-width="1.2" stroke-dasharray="4 4"/>
        <line x1="128" y1="60" x2="128" y2="236" stroke="#cbd5e1" stroke-width="1.2" stroke-dasharray="4 4"/>
        <text x="128" y="262" text-anchor="middle" font-size="12.5" fill="#475569">
          肉眼看似一張平滑密實的白紙
        </text>
        <text x="128" y="280" text-anchor="middle" font-size="11.5" fill="#64748b">
          Flat filter paper (naked eye)
        </text>

        <circle cx="164" cy="134" r="15" fill="rgba(56,189,248,0.18)" stroke="#0ea5e9" stroke-width="2.2"/>
        <line x1="173" y1="121" x2="368" y2="58" stroke="#0ea5e9" stroke-width="1.8" stroke-dasharray="5 4"/>
        <line x1="173" y1="147" x2="368" y2="238" stroke="#0ea5e9" stroke-width="1.8" stroke-dasharray="5 4"/>
        <text x="266" y="138" text-anchor="middle" font-size="12" font-weight="700" fill="#0284c7">顯微放大</text>
        <text x="266" y="155" text-anchor="middle" font-size="11" fill="#0369a1">Zoom In ×500</text>

        <text x="430" y="28" text-anchor="middle" font-size="14" font-weight="700" fill="#0f4c75">
          ② 放大觀察：濾紙有很多微細小孔
        </text>

        <circle cx="430" cy="148" r="108" fill="url(#zoomBg)" stroke="#38bdf8" stroke-width="3.2"/>

        <g clip-path="url(#zoomCircleClip)">
          <g stroke="#e2e8f0" stroke-width="13" stroke-linecap="round" opacity="0.92">
            <path d="M312 88 Q430 82 548 90" fill="none"/>
            <path d="M312 128 Q430 133 548 126" fill="none"/>
            <path d="M312 168 Q430 163 548 170" fill="none"/>
            <path d="M312 208 Q430 213 548 206" fill="none"/>
            <path d="M370 32 Q366 148 372 264" fill="none"/>
            <path d="M410 32 Q415 148 408 264" fill="none"/>
            <path d="M450 32 Q445 148 452 264" fill="none"/>
            <path d="M490 32 Q494 148 488 264" fill="none"/>
          </g>
          <g stroke="#f8fafc" stroke-width="3" stroke-linecap="round" opacity="0.65">
            <path d="M312 86 Q430 80 548 88" fill="none"/>
            <path d="M312 126 Q430 131 548 124" fill="none"/>
            <path d="M312 166 Q430 161 548 168" fill="none"/>
            <path d="M370 32 Q366 148 372 264" fill="none"/>
            <path d="M450 32 Q445 148 452 264" fill="none"/>
          </g>

          <g transform="translate(388, 108)">
            <polygon points="-22,-8 -8,-21 15,-16 23,4 9,20 -16,16" fill="#8b5a2b" stroke="#f5d0a9" stroke-width="1.8"/>
            <circle cx="18" cy="-16" r="9" fill="#dc2626"/>
            <path d="M14,-20 L22,-12 M22,-20 L14,-12" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/>
          </g>

          <g transform="translate(468, 108)">
            <circle cx="0" cy="0" r="15" fill="#facc15" stroke="#fef08a" stroke-width="1.8"/>
            <circle cx="13" cy="-12" r="8.5" fill="#dc2626"/>
            <path d="M9.5,-15.5 L16.5,-8.5 M16.5,-15.5 L9.5,-8.5" stroke="#fff" stroke-width="2" stroke-linecap="round"/>
          </g>

          <g transform="translate(390, 187)">
            <polygon points="0,-7 5.5,0 0,7 -5.5,0" fill="#7dd3fc" stroke="#e0f2fe" stroke-width="1.2"/>
            <circle cx="13" cy="-10" r="8" fill="#16a34a"/>
            <path d="M9.5,-10 L12,-7.5 L16.5,-12.5" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
          </g>

          <g transform="translate(470, 187)">
            <path d="M-6,1 Q-10,-3 -13,1" fill="none" stroke="#86efac" stroke-width="1.6" stroke-linecap="round"/>
            <ellipse cx="0" cy="1" rx="6.5" ry="3.8" fill="#4ade80" stroke="#15803d" stroke-width="1"/>
            <circle cx="2.5" cy="0.5" r="1" fill="#064e3b"/>
            <circle cx="13" cy="-10" r="8" fill="#16a34a"/>
            <path d="M9.5,-10 L12,-7.5 L16.5,-12.5" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
          </g>
        </g>

        <g transform="translate(556, 76)" font-size="12" font-weight="700">
          <rect x="0" y="0" width="114" height="58" rx="8" fill="#fef2f2" stroke="#fecaca"/>
          <text x="10" y="21" fill="#b91c1c">❌ 比小孔大</text>
          <text x="10" y="39" font-size="11" font-weight="500" fill="#7f1d1d">較大 &amp; 較小</text>
          <text x="10" y="52" font-size="11" font-weight="500" fill="#7f1d1d">不可溶雜質</text>

          <rect x="0" y="76" width="114" height="58" rx="8" fill="#f0fdf4" stroke="#bbf7d0"/>
          <text x="10" y="97" fill="#15803d">✓ 比小孔細小</text>
          <text x="10" y="115" font-size="11" font-weight="500" fill="#14532d">水、可溶雜質</text>
          <text x="10" y="128" font-size="11" font-weight="500" fill="#14532d">與微生物</text>
        </g>

        <text x="430" y="276" text-anchor="middle" font-size="12" fill="#475569">
          小孔就像超微細的篩子：只放行細小粒子，阻擋較大的不可溶雜質
        </text>
      </svg>
    `;
    }

    function openPaperModal() {
        if (ui.paperModal) ui.paperModal.classList.add("open");
    }

    function closePaperModal() {
        if (ui.paperModal) ui.paperModal.classList.remove("open");
    }

    function mount(controlsEl, statusTbodyEl) {
        controlsEl.innerHTML = `
      <div class="slider-block">
        <div class="slider-header">
          <div class="slider-label">
            🧪 過濾進度：<span id="m2ProgDisplay" class="time-value">0%</span>
          </div>
          <span class="phase-chip phase-alum">觀察重點：濾紙微細小孔 vs. 雜質體積</span>
        </div>
        <input id="m2ProgSlider" type="range" min="0" max="100" step="1" value="0" />
      </div>

      <div class="btn-group">
        <button id="m2PlayBtn" class="btn btn-primary">▶ 開始過濾 <span class="en">Start</span></button>
        <button id="m2PaperBtn" class="btn btn-paper">🔎 觀察濾紙小孔 <span class="en">Pores</span></button>
        <button id="m2MagBtn" class="btn btn-alum">🔍 橫切面放大鏡：開 <span class="en">Zoom On</span></button>
        <button id="m2ResetBtn" class="btn btn-reset">↺ 重置 <span class="en">Reset</span></button>
      </div>

      <div id="m2QuizCard" class="quiz-card" style="display: none;">
        <div class="quiz-question">
          🤔 <strong>迷思大挑戰：</strong>濾液看起來已經完全清澈透明，現在可以直接飲用嗎？
        </div>
        <div class="quiz-options">
          <button type="button" id="m2QuizYes" class="quiz-btn">✅ 可以，水已經完全清澈</button>
          <button type="button" id="m2QuizNo" class="quiz-btn">❌ 不可以，仍可能有看不見的雜質</button>
        </div>
        <div id="m2QuizFeedback" class="quiz-feedback" style="display: none;"></div>
      </div>

      <div id="m2PaperModal" class="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="m2ModalTitle">
        <div class="modal-dialog">
          <div class="modal-header">
            <h3 id="m2ModalTitle">🔎 認識濾紙：為甚麼白紙可以隔開雜質？</h3>
            <button type="button" id="m2ModalCloseX" class="modal-close" aria-label="關閉">✕</button>
          </div>
          <div class="modal-body">
            <div class="paper-svg-wrap">
              ${buildFlatFilterPaperSVG()}
            </div>
            <div class="modal-note">
              <strong>💡 科學重點：</strong>
              濾紙並不是完全密封的！用顯微鏡放大後，會發現<strong>濾紙有很多微細小孔</strong>。
              較大和較小的不可溶雜質體積比小孔大，會被擋在紙上成為<strong>殘渣</strong>；
              而水、可溶雜質和微生物比小孔細小，會穿過小孔流下去成為<strong>濾液</strong>。
            </div>
          </div>
          <div class="modal-footer">
            <button type="button" id="m2ModalCloseBtn" class="btn btn-primary">明白了，返回實驗</button>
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
            playBtn: document.getElementById("m2PlayBtn"),
            paperBtn: document.getElementById("m2PaperBtn"),
            magBtn: document.getElementById("m2MagBtn"),
            resetBtn: document.getElementById("m2ResetBtn"),
            quizCard: document.getElementById("m2QuizCard"),
            quizBtnYes: document.getElementById("m2QuizYes"),
            quizBtnNo: document.getElementById("m2QuizNo"),
            quizFeedback: document.getElementById("m2QuizFeedback"),
            paperModal: document.getElementById("m2PaperModal"),
            modalCloseX: document.getElementById("m2ModalCloseX"),
            modalCloseBtn: document.getElementById("m2ModalCloseBtn"),
            stLarge: document.getElementById("m2StLarge"),
            stSmall: document.getElementById("m2StSmall"),
            stSoluble: document.getElementById("m2StSoluble"),
            stMicrobe: document.getElementById("m2StMicrobe"),
        };

        ui.playBtn.addEventListener("click", () => {
            if (state.progress >= 1) {
                state.progress = 0;
                state.quizAnswer = null;
                ui.progSlider.value = "0";
                ui.progDisplay.textContent = "0%";
                initSimulation(); // 完整重置粒子與放大鏡隊列，確保從頭流下
            }
            state.isPlaying = !state.isPlaying;
            syncControlsUI();
        });

        ui.progSlider.addEventListener("input", () => {
            const prevProg = state.progress;
            state.progress = parseInt(ui.progSlider.value, 10) / 100;
            ui.progDisplay.textContent = Math.round(state.progress * 100) + "%";
            if (state.progress < 0.95) state.quizAnswer = null;

            if (state.progress <= 0.04) {
                resetZoomStream();
            } else if (prevProg <= 0.04 && state.progress > 0.20) {
                resetZoomStream();
                state.zoomStream.forEach((z, idx) => {
                    z.yNorm = (idx / state.zoomStream.length) * 0.92;
                });
            }

            if (state.progress > 0.04) {
                const upperWaterFrac = getMagnifierUpperWaterFrac(state.progress);
                const minAllowedYNorm = lerp(0.50, 0.0, upperWaterFrac);
                for (const z of state.zoomStream) {
                    if (state.progress >= 0.94) {
                        if (z.yNorm < 0) {
                            z.done = true;
                        } else if (z.yNorm < 0.62) {
                            z.done = false;
                            z.yNorm = 0.62 + (z.phase / (Math.PI * 2)) * 0.28;
                        }
                    } else if (!z.done && z.yNorm >= 0 && z.yNorm < minAllowedYNorm) {
                        z.yNorm = minAllowedYNorm;
                    }
                }
            }
            syncControlsUI();
        });

        ui.paperBtn.addEventListener("click", openPaperModal);
        ui.modalCloseX.addEventListener("click", closePaperModal);
        ui.modalCloseBtn.addEventListener("click", closePaperModal);
        ui.paperModal.addEventListener("click", (e) => {
            if (e.target === ui.paperModal) closePaperModal();
        });

        keydownHandler = (e) => {
            if (e.key === "Escape") closePaperModal();
        };
        window.addEventListener("keydown", keydownHandler);

        ui.magBtn.addEventListener("click", () => {
            state.showMagnifier = !state.showMagnifier;
            syncControlsUI();
        });

        ui.resetBtn.addEventListener("click", resetSimulation);

        ui.quizBtnYes.addEventListener("click", () => {
            state.quizAnswer = "yes";
            renderQuizFeedback();
        });

        ui.quizBtnNo.addEventListener("click", () => {
            state.quizAnswer = "no";
            renderQuizFeedback();
        });

        initSimulation();
        syncControlsUI();
        updateStatusAndTips();
    }

    function resetSimulation() {
        state.isPlaying = false;
        state.progress = 0;
        state.quizAnswer = null;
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
        statusTitle: "濾液（燒杯 B）雜質檢查",
        mount,
        unmount() {
            state.isPlaying = false;
            if (keydownHandler) {
                window.removeEventListener("keydown", keydownHandler);
                keydownHandler = null;
            }
        },
        update,
        render,
        onGlobalStateChange() {
            if (state.progress >= 0.95) {
                renderQuizFeedback();
            }
            updateStatusAndTips();
        },
    });
})();