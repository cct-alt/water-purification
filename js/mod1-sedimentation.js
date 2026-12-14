/**
 * js/mod1-sedimentation.js
 * 模組一：沉積法（Sedimentation）
 *
 * 教學流程設計：
 * - 0–15 分鐘：自然沉積期（較大不可溶雜質沉底，幼泥持續懸浮；到達 15 分鐘自動暫停提示）。
 * - 15–30 分鐘：可選擇「不加明礬繼續靜置」作對照，或按下「加入明礬」觀察三階段變化：
 *     階段 1 (15.0–17.5 分)：明礬晶體落入水中並分散
 *     階段 2 (17.5–21.5 分)：約 80% 幼泥互相靠攏黏合結塊（凝絮）
 *     階段 3 (21.5–29.0 分)：凝絮團塊加速沉底，刻意保留約 20% 幼泥繼續懸浮（銜接過濾法）
 * - 傾析修正：傾析後燒杯 A 剩餘底層液體維持原本混濁泥水顏色，不會變淺藍。
 */
(function () {
    const { utils, draw, setTip } = window.WaterApp;
    const { clamp, lerp, easeOutQuad, easeInOutQuad, smoothstep } = utils;

    const LARGE_COUNT = 32;
    const SMALL_COUNT = 48;
    const RESIDUAL_SMALL_COUNT = 10; // 約 21% 幼泥不結塊，保留懸浮以銜接模組二
    const CLUSTER_COUNT = 10;        // 其餘 38 顆幼泥分成 10 個團塊（每團 3–4 顆）
    const SOLUBLE_COUNT = 42;
    const MICROBE_COUNT = 15;

    const state = {
        isPlaying: false,
        timeMin: 0,           // 0 ~ 30 分鐘
        pausedAt15: false,    // 是否已在 15 分鐘自動暫停過一次
        alumAdded: false,     // 是否已加入明礬（僅於 timeMin >= 15 解鎖）
        decantState: "idle",  // 'idle' | 'pouring' | 'done'
        decantProg: 0,        // 0 ~ 1
        particles: [],
        clusters: [],
        alumGrains: [],       // 預設明礬晶體（與時間軸聯動，支援滑桿來回重播）
    };

    let ui = {};

    // 初始化粒子、凝絮團塊中心與明礬晶體
    function initSimulation() {
        // 1. 建立 10 個明礬凝絮團塊中心
        const clusters = [];
        for (let c = 0; c < CLUSTER_COUNT; c++) {
            const col = c % 5;
            const row = Math.floor(c / 5);
            clusters.push({
                id: c,
                cx: 0.14 + col * 0.175 + (Math.random() - 0.5) * 0.06,
                startCy: 0.22 + row * 0.30 + (Math.random() - 0.5) * 0.12,
                endCy: 0.81 + Math.random() * 0.10,
                sinkStart: 0.42 + Math.random() * 0.10, // 對應 tAlum (15–30 分)
                sinkEnd: 0.78 + Math.random() * 0.16,
            });
        }
        state.clusters = clusters;

        // 2. 建立灑落的明礬白色晶體（28 顆）
        const grains = [];
        for (let i = 0; i < 28; i++) {
            grains.push({
                rx: 0.22 + Math.random() * 0.56,
                targetNx: 0.12 + Math.random() * 0.76,
                targetNy: 0.14 + Math.random() * 0.68,
                delay: Math.random() * 0.05,
                r: 2.2 + Math.random() * 1.6,
            });
        }
        state.alumGrains = grains;

        // 3. 建立四種雜質粒子
        const list = [];

        // (A) 較大的不可溶雜質（0–13 分鐘自然沉底）
        for (let i = 0; i < LARGE_COUNT; i++) {
            const sides = 5 + Math.floor(Math.random() * 3);
            const verts = [];
            const baseR = 5.4 + Math.random() * 3.4;
            for (let s = 0; s < sides; s++) {
                const angle = (s / sides) * Math.PI * 2;
                const r = baseR * (0.72 + Math.random() * 0.42);
                verts.push({ x: Math.cos(angle) * r, y: Math.sin(angle) * r });
            }
            const startNx = 0.09 + Math.random() * 0.82;
            const startNy = 0.08 + Math.random() * 0.76;
            list.push({
                type: "large",
                beaker: "A",
                startNx,
                startNy,
                nx: startNx,
                ny: startNy,
                endNy: 0.89 + Math.random() * 0.08,
                settleDuration: 5.5 + Math.random() * 7.5, // 5.5~13 分鐘完成沉底
                rot: Math.random() * Math.PI * 2,
                verts,
                color: i % 2 === 0 ? "#8b5a2b" : "#70421c",
                transferAt: 0.2 + Math.random() * 0.55,
                bNx: 0.1 + Math.random() * 0.8,
                bNy: 0.16 + Math.random() * 0.72,
            });
        }

        // (B) 較小的不可溶雜質（38 顆會受明礬結塊，10 顆刻意保留懸浮）
        for (let i = 0; i < SMALL_COUNT; i++) {
            const isResidual = i < RESIDUAL_SMALL_COUNT;
            const clusterId = isResidual ? -1 : (i - RESIDUAL_SMALL_COUNT) % CLUSTER_COUNT;
            const cluster = clusterId >= 0 ? clusters[clusterId] : null;

            // 團塊成員初始位置靠近所屬團塊附近（但分開懸浮），結塊時平滑靠攏
            const startNx = cluster
                ? clamp(cluster.cx + (Math.random() - 0.5) * 0.28, 0.08, 0.92)
                : 0.08 + Math.random() * 0.84;
            const startNy = cluster
                ? clamp(cluster.startCy + (Math.random() - 0.5) * 0.28, 0.08, 0.84)
                : 0.08 + Math.random() * 0.78;

            const angle = Math.random() * Math.PI * 2;
            const dist = 0.012 + Math.random() * 0.024;
            list.push({
                type: "small",
                beaker: "A",
                isResidual,
                clusterId,
                startNx,
                startNy,
                nx: startNx,
                ny: startNy,
                offsetX: Math.cos(angle) * dist,
                offsetY: Math.sin(angle) * dist * 0.85,
                r: isResidual ? 2.1 + Math.random() * 0.8 : 2.6 + Math.random() * 1.3,
                phase: Math.random() * Math.PI * 2,
                transferAt: 0.18 + Math.random() * 0.62,
                bNx: 0.08 + Math.random() * 0.84,
                bNy: 0.10 + Math.random() * 0.80,
            });
        }

        // (C) 可溶雜質
        for (let i = 0; i < SOLUBLE_COUNT; i++) {
            const startNx = 0.07 + Math.random() * 0.86;
            const startNy = 0.07 + Math.random() * 0.84;
            list.push({
                type: "soluble",
                beaker: "A",
                startNx,
                startNy,
                nx: startNx,
                ny: startNy,
                r: 2.3 + Math.random() * 1.1,
                phase: Math.random() * Math.PI * 2,
                transferAt: 0.16 + Math.random() * 0.66,
                bNx: 0.07 + Math.random() * 0.86,
                bNy: 0.09 + Math.random() * 0.82,
            });
        }

        // (D) 微生物
        for (let i = 0; i < MICROBE_COUNT; i++) {
            const angle = Math.random() * Math.PI * 2;
            const speed = 0.08 + Math.random() * 0.07;
            list.push({
                type: "microbe",
                beaker: "A",
                nx: 0.12 + Math.random() * 0.76,
                ny: 0.12 + Math.random() * 0.74,
                vx: Math.cos(angle) * speed,
                vy: Math.sin(angle) * speed,
                phase: Math.random() * Math.PI * 2,
                transferAt: 0.18 + Math.random() * 0.62,
                bNx: 0.12 + Math.random() * 0.76,
                bNy: 0.15 + Math.random() * 0.72,
            });
        }

        state.particles = list;
    }

    // 取得明礬作用進度（0 = 15 分鐘剛加入，1 = 30 分鐘完成）
    function getAlumProgress() {
        if (!state.alumAdded || state.timeMin < 15) return 0;
        return clamp((state.timeMin - 15) / 15, 0, 1);
    }

    // 判斷目前屬於哪一個明礬子階段
    function getAlumSubStage() {
        if (!state.alumAdded || state.timeMin < 15) return "none";
        const t = getAlumProgress();
        if (t < 0.18) return "drop";       // 15.0–17.7 分：明礬落水分散
        if (t < 0.45) return "floc";       // 17.7–21.8 分：幼泥黏合結塊
        if (t < 0.90) return "sink";       // 21.8–28.5 分：團塊加速沉底
        return "settled";                  // 28.5–30.0 分：大部分已沉底（留少量）
    }

    // 判斷單一粒子在燒杯 A 是否已沉澱到底部
    function isParticleSettled(p) {
        if (p.type === "large") {
            return clamp(state.timeMin / p.settleDuration, 0, 1) >= 0.85;
        }
        if (p.type === "small" && !p.isResidual && state.alumAdded && state.timeMin >= 15) {
            const tAlum = getAlumProgress();
            const cluster = state.clusters[p.clusterId];
            const sinkProg = clamp((tAlum - cluster.sinkStart) / (cluster.sinkEnd - cluster.sinkStart), 0, 1);
            return sinkProg >= 0.82;
        }
        return false;
    }

    // 計算燒杯內未沉降的不可溶雜質比例（用於宏觀液體混濁度）
    function getBeakerTurbidity(beakerId) {
        let unsettledLarge = 0;
        let unsettledSmall = 0;
        for (const p of state.particles) {
            if (p.beaker !== beakerId) continue;
            const settled = beakerId === "A" ? isParticleSettled(p) : false;
            if (p.type === "large" && !settled) unsettledLarge++;
            if (p.type === "small" && !settled) unsettledSmall++;
        }
        return {
            largeRatio: unsettledLarge / LARGE_COUNT,
            smallRatio: unsettledSmall / SMALL_COUNT,
        };
    }

    // 更新模擬物理
    function update(dt, clock) {
        // 1. 自動推進時間（1 秒真實時間 = 2.2 分鐘虛擬時間）
        if (state.isPlaying && state.decantState === "idle") {
            const prevTime = state.timeMin;
            state.timeMin += dt * 2.2;

            // 在 15 分鐘自然沉積結束點自動暫停一次，提醒老師／學生觀察並決定是否加明礬
            if (prevTime < 15 && state.timeMin >= 15 && !state.alumAdded && !state.pausedAt15) {
                state.timeMin = 15;
                state.isPlaying = false;
                state.pausedAt15 = true;
            } else if (state.timeMin >= 30) {
                state.timeMin = 30;
                state.isPlaying = false;
            }

            ui.timeSlider.value = state.timeMin.toFixed(1);
            ui.timeDisplay.textContent = state.timeMin.toFixed(1);
            syncControlsUI();
        }

        // 2. 傾析動畫進度
        if (state.decantState === "pouring") {
            state.decantProg += dt * 0.35;
            if (state.decantProg >= 1) {
                state.decantProg = 1;
                state.decantState = "done";
                syncControlsUI();
            }
        }

        const tAlum = getAlumProgress();
        const clumpProg = smoothstep((tAlum - 0.17) / 0.27); // 17.5–21.5 分完成結塊靠攏

        // 3. 更新每顆粒子座標
        for (const p of state.particles) {
            // 傾析時，未沉底的粒子隨水流入燒杯 B
            if (state.decantState === "pouring" || state.decantState === "done") {
                if (!isParticleSettled(p) && state.decantProg >= p.transferAt && p.beaker === "A") {
                    p.beaker = "B";
                    p.nx = p.bNx;
                    p.ny = p.bNy;
                }
            }

            if (p.type === "large") {
                if (p.beaker === "A") {
                    const prog = clamp(state.timeMin / p.settleDuration, 0, 1);
                    p.nx = p.startNx;
                    p.ny = lerp(p.startNy, p.endNy, easeOutQuad(prog));
                } else {
                    // 過早傾析流到燒杯 B 的沙粒會慢慢下沉
                    p.ny = Math.min(0.92, p.ny + dt * 0.12);
                }
            } else if (p.type === "small") {
                if (p.beaker === "A") {
                    if (!p.isResidual && state.alumAdded && state.timeMin >= 15) {
                        const c = state.clusters[p.clusterId];
                        const sinkProg = easeInOutQuad(
                            clamp((tAlum - c.sinkStart) / (c.sinkEnd - c.sinkStart), 0, 1)
                        );
                        const curCy = lerp(c.startCy, c.endCy, sinkProg);
                        const targetNx = clamp(c.cx + p.offsetX, 0.08, 0.92);
                        const targetNy = clamp(curCy + p.offsetY, 0.08, 0.94);

                        // 結塊前微幅漂浮，結塊後緊緊聚在團塊中心一起下沉
                        const floatX = Math.cos(clock * 1.1 + p.phase) * 0.012 * (1 - clumpProg);
                        const floatY = Math.sin(clock * 1.4 + p.phase) * 0.02 * (1 - clumpProg);
                        p.nx = lerp(p.startNx + floatX, targetNx, clumpProg);
                        p.ny = lerp(p.startNy + floatY, targetNy, clumpProg);
                    } else {
                        // 未加明礬，或屬於保留的 20% 微細幼泥：持續懸浮漂移
                        p.nx = clamp(p.startNx + Math.cos(clock * 1.1 + p.phase) * 0.014, 0.07, 0.93);
                        p.ny = clamp(p.startNy + Math.sin(clock * 1.4 + p.phase) * 0.026, 0.07, 0.89);
                    }
                } else {
                    // 燒杯 B 內的懸浮幼泥
                    p.nx = clamp(p.bNx + Math.cos(clock * 1.1 + p.phase) * 0.014, 0.07, 0.93);
                    p.ny = clamp(p.bNy + Math.sin(clock * 1.4 + p.phase) * 0.025, 0.08, 0.89);
                }
            } else if (p.type === "soluble") {
                const baseX = p.beaker === "A" ? p.startNx : p.bNx;
                const baseY = p.beaker === "A" ? p.startNy : p.bNy;
                p.nx = baseX;
                p.ny = clamp(baseY + Math.cos(clock * 1.1 + p.phase) * 0.015, 0.06, 0.92);
            } else if (p.type === "microbe") {
                p.nx += p.vx * dt;
                p.ny += p.vy * dt;
                if (Math.random() < 0.03) {
                    const turn = (Math.random() - 0.5) * 1.1;
                    const cos = Math.cos(turn);
                    const sin = Math.sin(turn);
                    const nvx = p.vx * cos - p.vy * sin;
                    const nvy = p.vx * sin + p.vy * cos;
                    p.vx = nvx;
                    p.vy = nvy;
                }
                if (p.nx < 0.09) { p.nx = 0.09; p.vx = Math.abs(p.vx); }
                if (p.nx > 0.91) { p.nx = 0.91; p.vx = -Math.abs(p.vx); }
                if (p.ny < 0.09) { p.ny = 0.09; p.vy = Math.abs(p.vy); }
                if (p.ny > 0.88) { p.ny = 0.88; p.vy = -Math.abs(p.vy); }
            }
        }

        updateStatusAndTips();
    }

    // 繪製單一燒杯（包含液體濁度、凝絮外圈、粒子、沉積層、玻璃外框）
    function drawBeaker(ctx, opts, clock) {
        const { x, y, w, h, fillRatio, beakerId, angle = 0, labelZh, labelEn, pourFrac = 0 } = opts;
        const microView = window.WaterApp.state.microView;
        const showEnglish = window.WaterApp.state.showEnglish;

        ctx.save();
        ctx.translate(x + w / 2, y + h / 2);
        ctx.rotate(angle);
        ctx.translate(-w / 2, -h / 2);

        const innerPad = 7;
        const liquidMaxH = h - 22;
        const liquidH = Math.max(0, liquidMaxH * fillRatio);
        const liquidTop = h - 8 - liquidH;
        const liquidBottom = h - 8;

        // 1. 液體與內部粒子（裁切於燒杯內壁）
        if (liquidH > 1) {
            const { largeRatio, smallRatio } = getBeakerTurbidity(beakerId);

            ctx.save();
            ctx.beginPath();
            ctx.roundRect(innerPad, liquidTop, w - innerPad * 2, liquidH, [2, 2, 10, 10]);
            ctx.clip();

            if (microView) {
                const grad = ctx.createLinearGradient(0, liquidTop, 0, liquidBottom);
                grad.addColorStop(0, "rgba(56, 189, 248, 0.24)");
                grad.addColorStop(1, "rgba(14, 116, 144, 0.36)");
                ctx.fillStyle = grad;
                ctx.fillRect(innerPad, liquidTop, w - innerPad * 2, liquidH);
            } else {
                // 基底清澈水色
                const baseWater = ctx.createLinearGradient(0, liquidTop, 0, liquidBottom);
                baseWater.addColorStop(0, "rgba(186, 230, 253, 0.56)");
                baseWater.addColorStop(1, "rgba(125, 211, 252, 0.66)");
                ctx.fillStyle = baseWater;
                ctx.fillRect(innerPad, liquidTop, w - innerPad * 2, liquidH);

                // 宏觀混濁色層
                if (beakerId === "A") {
                    // 【重點修正】燒杯 A 即使已沉澱或傾析後，底層剩餘泥水仍維持原混濁啡黃色，絕不變淺藍！
                    const upperMudAlpha = clamp(largeRatio * 0.52 + smallRatio * 0.58 + 0.16, 0.22, 0.86);
                    const bottomMudAlpha = clamp(0.68 + pourFrac * 0.24, 0.68, 0.92);
                    const topAlpha = lerp(upperMudAlpha, 0.78, smoothstep(pourFrac));

                    const mudGrad = ctx.createLinearGradient(0, liquidTop, 0, liquidBottom);
                    mudGrad.addColorStop(0, `rgba(176, 142, 86, ${topAlpha.toFixed(2)})`);
                    mudGrad.addColorStop(0.65, `rgba(162, 126, 72, ${Math.max(topAlpha, 0.62).toFixed(2)})`);
                    mudGrad.addColorStop(1, `rgba(134, 98, 52, ${bottomMudAlpha.toFixed(2)})`);
                    ctx.fillStyle = mudGrad;
                    ctx.fillRect(innerPad, liquidTop, w - innerPad * 2, liquidH);

                    // 底部沉積物層
                    const settledLarge = state.particles.filter(
                        (p) => p.beaker === "A" && p.type === "large" && isParticleSettled(p)
                    ).length;
                    const settledSmall = state.particles.filter(
                        (p) => p.beaker === "A" && p.type === "small" && isParticleSettled(p)
                    ).length;
                    const sedH = (settledLarge / LARGE_COUNT) * 19 + (settledSmall / SMALL_COUNT) * 11;
                    if (sedH > 1.5) {
                        const sedGrad = ctx.createLinearGradient(0, liquidBottom - sedH, 0, liquidBottom);
                        sedGrad.addColorStop(0, "#9c7244");
                        sedGrad.addColorStop(1, "#5c3b1e");
                        ctx.fillStyle = sedGrad;
                        ctx.beginPath();
                        ctx.moveTo(innerPad, liquidBottom);
                        ctx.lineTo(innerPad, liquidBottom - sedH);
                        ctx.quadraticCurveTo(w / 2, liquidBottom - sedH - 5, w - innerPad, liquidBottom - sedH);
                        ctx.lineTo(w - innerPad, liquidBottom);
                        ctx.closePath();
                        ctx.fill();
                    }
                } else {
                    // 燒杯 B：根據流過來的不可溶雜質決定濁度
                    // 若加了明礬，仍有約 20% 幼泥 -> 明顯比沒加明礬清澈，但仍帶輕微淡黃微霧（呈現仍需過濾）
                    const mudAlpha = clamp(largeRatio * 0.55 + smallRatio * 0.62, 0, 0.85);
                    if (mudAlpha > 0.02) {
                        const mudGrad = ctx.createLinearGradient(0, liquidTop, 0, liquidBottom);
                        mudGrad.addColorStop(0, `rgba(184, 154, 98, ${(mudAlpha * 0.78).toFixed(2)})`);
                        mudGrad.addColorStop(1, `rgba(164, 132, 78, ${mudAlpha.toFixed(2)})`);
                        ctx.fillStyle = mudGrad;
                        ctx.fillRect(innerPad, liquidTop, w - innerPad * 2, liquidH);
                    }
                }
            }

            // 2. 在燒杯 A 繪製明礬凝絮的白色半透明黏合團塊外圈（階段 2–3）
            const tAlum = getAlumProgress();
            if (beakerId === "A" && state.alumAdded && tAlum > 0.16) {
                const haloStrength = smoothstep((tAlum - 0.16) / 0.24);
                for (const c of state.clusters) {
                    const sinkProg = easeInOutQuad(
                        clamp((tAlum - c.sinkStart) / (c.sinkEnd - c.sinkStart), 0, 1)
                    );
                    const curCy = lerp(c.startCy, c.endCy, sinkProg);
                    const cxPx = innerPad + c.cx * (w - innerPad * 2);
                    let cyPx;
                    if (sinkProg >= 0.82) {
                        const bottomOffset = (1 - curCy) * liquidMaxH;
                        cyPx = liquidBottom - Math.min(bottomOffset, liquidH - 6);
                    } else {
                        cyPx = liquidTop + curCy * liquidH;
                    }

                    ctx.save();
                    ctx.beginPath();
                    ctx.arc(cxPx, cyPx, 10.5 * haloStrength, 0, Math.PI * 2);
                    ctx.fillStyle = microView
                        ? `rgba(224, 242, 254, ${(0.34 * haloStrength).toFixed(2)})`
                        : `rgba(241, 245, 249, ${(0.38 * haloStrength).toFixed(2)})`;
                    ctx.fill();
                    ctx.strokeStyle = microView
                        ? `rgba(125, 211, 252, ${(0.65 * haloStrength).toFixed(2)})`
                        : `rgba(226, 232, 240, ${(0.55 * haloStrength).toFixed(2)})`;
                    ctx.lineWidth = 1.2;
                    ctx.setLineDash([2.5, 2.5]);
                    ctx.stroke();
                    ctx.restore();
                }
            }

            // 3. 在燒杯 A 繪製階段 1 水中擴散的明礬白色微粒（15.0–19.0 分鐘）
            if (beakerId === "A" && state.alumAdded && tAlum > 0 && tAlum < 0.28) {
                for (const g of state.alumGrains) {
                    const localT = clamp((tAlum - g.delay) / 0.22, 0, 1);
                    if (localT <= 0 || localT >= 1) continue;
                    const gx = innerPad + lerp(g.rx, g.targetNx, easeOutQuad(localT)) * (w - innerPad * 2);
                    const gy = liquidTop + lerp(0.02, g.targetNy, easeOutQuad(localT)) * liquidH;
                    const alpha = localT < 0.7 ? 0.9 : (1 - localT) / 0.3;
                    ctx.save();
                    ctx.beginPath();
                    ctx.arc(gx, gy, g.r, 0, Math.PI * 2);
                    ctx.fillStyle = `rgba(240, 249, 255, ${alpha.toFixed(2)})`;
                    ctx.fill();
                    ctx.restore();
                }
            }

            // 4. 繪製四種雜質粒子
            for (const p of state.particles) {
                if (p.beaker !== beakerId) continue;
                if (!microView && (p.type === "soluble" || p.type === "microbe")) continue;

                const px = innerPad + p.nx * (w - innerPad * 2);
                let py;
                if (beakerId === "A" && isParticleSettled(p)) {
                    const bottomOffset = (1 - p.ny) * liquidMaxH;
                    py = liquidBottom - Math.min(bottomOffset, liquidH - 4);
                } else {
                    py = liquidTop + p.ny * liquidH;
                }

                if (p.type === "large") {
                    draw.largeParticle(ctx, px, py, p.verts, p.rot, p.color, microView);
                } else if (p.type === "small") {
                    draw.smallParticle(ctx, px, py, p.r, microView, p.isResidual);
                } else if (p.type === "soluble") {
                    draw.solubleParticle(ctx, px, py, p.r, clock, p.phase);
                } else if (p.type === "microbe") {
                    draw.microbe(ctx, px, py, Math.atan2(p.vy, p.vx), clock, p.phase, false);
                }
            }

            // 水面高光線
            ctx.beginPath();
            ctx.moveTo(innerPad, liquidTop + 1);
            ctx.lineTo(w - innerPad, liquidTop + 1);
            ctx.strokeStyle = microView ? "rgba(125, 211, 252, 0.75)" : "rgba(255, 255, 255, 0.75)";
            ctx.lineWidth = 2;
            ctx.stroke();

            ctx.restore();
        }

        // 5. 燒杯玻璃外框
        draw.beakerGlass(ctx, w, h, microView);

        ctx.restore();

        // 6. 燒杯底部標籤（保持水平）
        if (angle === 0) {
            ctx.save();
            ctx.textAlign = "center";
            ctx.fillStyle = microView ? "#e2e8f0" : "#1e293b";
            ctx.font = "700 14px 'PingFang HK', 'Microsoft JhengHei', sans-serif";
            ctx.fillText(labelZh, x + w / 2, y + h + 24);
            if (showEnglish && labelEn) {
                ctx.fillStyle = microView ? "#94a3b8" : "#64748b";
                ctx.font = "500 12px sans-serif";
                ctx.fillText(labelEn, x + w / 2, y + h + 42);
            }
            ctx.restore();
        }
    }

    // 主畫布繪製
    function render(ctx, W, H, clock) {
        const microView = window.WaterApp.state.microView;
        const showEnglish = window.WaterApp.state.showEnglish;

        // 實驗室桌面線
        const tableY = H * 0.78;
        ctx.fillStyle = microView ? "rgba(0,0,0,0.25)" : "rgba(15,23,42,0.07)";
        ctx.fillRect(0, tableY, W, 3);

        const bw = Math.min(185, W * 0.28);
        const bh = Math.min(220, H * 0.54);
        const baseAy = tableY - bh + 4;
        const baseAx = W * 0.28 - bw / 2;
        const baseBx = W * 0.72 - bw / 2;
        const baseBy = tableY - bh + 4;

        let ax = baseAx;
        let ay = baseAy;
        let aAngle = 0;
        let fillA = 0.80;
        let fillB = 0;
        let pourFrac = 0;

        if (state.decantState === "pouring") {
            const p = state.decantProg;
            let lift = 0;
            if (p < 0.2) lift = p / 0.2;
            else if (p <= 0.8) lift = 1;
            else lift = (1 - p) / 0.2;

            pourFrac = clamp((p - 0.15) / 0.65, 0, 1);
            ax = baseAx + (baseBx - baseAx - bw * 0.72) * lift;
            ay = baseAy - 110 * lift;
            aAngle = 0.62 * lift;
            fillA = 0.80 - 0.60 * pourFrac;
            fillB = 0.60 * pourFrac;

            // 傾析倒出的水柱
            if (p > 0.16 && p < 0.82) {
                const spoutX = ax + bw * 0.96;
                const spoutY = ay + bh * 0.12;
                const targetX = baseBx + bw * 0.42;
                const targetY = baseBy + bh - 12 - (bh - 22) * fillB;

                const alumSettled = state.alumAdded && getAlumProgress() >= 0.85;
                ctx.save();
                ctx.beginPath();
                ctx.moveTo(spoutX, spoutY);
                ctx.quadraticCurveTo(targetX - 8, spoutY + 30, targetX, targetY);
                ctx.strokeStyle = microView
                    ? "rgba(56, 189, 248, 0.72)"
                    : alumSettled
                        ? "rgba(165, 198, 206, 0.78)" // 較清但略帶淡霧
                        : "rgba(180, 145, 88, 0.78)"; // 混濁泥黃
                ctx.lineWidth = 9;
                ctx.lineCap = "round";
                ctx.stroke();
                ctx.restore();
            }
        } else if (state.decantState === "done") {
            fillA = 0.20;
            fillB = 0.60;
            pourFrac = 1;
        }

        // 繪製燒杯 B
        drawBeaker(ctx, {
            x: baseBx,
            y: baseBy,
            w: bw,
            h: bh,
            fillRatio: fillB,
            beakerId: "B",
            angle: 0,
            labelZh: state.decantState === "done" ? "燒杯 B：傾析後的水" : "燒杯 B（準備接收）",
            labelEn: state.decantState === "done" ? "Decanted Water" : "Empty Beaker",
        }, clock);

        // 繪製燒杯 A
        drawBeaker(ctx, {
            x: ax,
            y: ay,
            w: bw,
            h: bh,
            fillRatio: fillA,
            beakerId: "A",
            angle: aAngle,
            pourFrac,
            labelZh: state.decantState === "done" ? "燒杯 A：留下的沉積物" : "燒杯 A：含雜質泥水",
            labelEn: state.decantState === "done" ? "Sediment Left Behind" : "Muddy Water",
        }, clock);

        // 階段 1：繪製從燒杯 A 上方灑入水面的明礬晶體（15.0–17.5 分鐘）
        const tAlum = getAlumProgress();
        if (state.alumAdded && tAlum > 0 && tAlum < 0.17 && state.decantState === "idle") {
            const dropProg = clamp(tAlum / 0.15, 0, 1);
            ctx.save();
            // 小藥匙／明礬粉末傾倒標示
            ctx.fillStyle = microView ? "#bae6fd" : "#0369a1";
            ctx.font = "700 13px 'PingFang HK', 'Microsoft JhengHei', sans-serif";
            ctx.textAlign = "center";
            ctx.fillText("✨ 明礬晶體落入水中", baseAx + bw / 2, baseAy - 36);

            for (const g of state.alumGrains) {
                const localDrop = clamp((dropProg - g.delay * 2.5) * 1.4, 0, 1);
                if (localDrop <= 0 || localDrop >= 1) continue;
                const gx = baseAx + g.rx * bw;
                const gy = lerp(baseAy - 24, baseAy + bh * 0.28, localDrop);
                ctx.beginPath();
                ctx.arc(gx, gy, g.r, 0, Math.PI * 2);
                ctx.fillStyle = microView ? "rgba(224, 242, 254, 0.95)" : "rgba(255, 255, 255, 0.95)";
                ctx.fill();
                ctx.strokeStyle = "rgba(56, 189, 248, 0.65)";
                ctx.lineWidth = 0.8;
                ctx.stroke();
            }
            ctx.restore();
        }

        // 標註「沉積物 Sediment」
        const settledLargeCount = state.particles.filter(
            (p) => p.beaker === "A" && p.type === "large" && isParticleSettled(p)
        ).length;
        if (settledLargeCount >= 22 && state.decantState !== "pouring") {
            const tagX = baseAx - 14;
            const tagY = baseAy + bh - 18;
            if (tagX > 70) {
                ctx.save();
                ctx.strokeStyle = microView ? "#fbbf24" : "#b45309";
                ctx.fillStyle = microView ? "#fde68a" : "#92400e";
                ctx.lineWidth = 1.6;
                ctx.beginPath();
                ctx.moveTo(tagX - 8, tagY);
                ctx.lineTo(baseAx + 12, tagY);
                ctx.stroke();
                ctx.textAlign = "right";
                ctx.font = "700 13px 'PingFang HK', 'Microsoft JhengHei', sans-serif";
                ctx.fillText("沉積物", tagX - 12, tagY - 2);
                if (showEnglish) {
                    ctx.font = "500 11px sans-serif";
                    ctx.fillText("Sediment", tagX - 12, tagY + 13);
                }
                ctx.restore();
            }
        }

        // 右上角明礬步驟進度浮動標籤
        const subStage = getAlumSubStage();
        if (subStage !== "none" && state.decantState === "idle") {
            const stageLabels = {
                drop: "✨ 步驟 1/3：明礬落入水中並分散",
                floc: "🫧 步驟 2/3：幼泥互相黏合結塊（凝絮）",
                sink: "⬇️ 步驟 3/3：凝絮團塊變重沉底（留少量微粒）",
                settled: "✅ 明礬沉降完成（仍有少量幼泥懸浮）",
            };
            ctx.save();
            const text = stageLabels[subStage];
            ctx.font = "700 13px 'PingFang HK', 'Microsoft JhengHei', sans-serif";
            const tw = ctx.measureText(text).width;
            const boxW = tw + 24;
            const boxX = W - boxW - 14;
            const boxY = 12;

            ctx.beginPath();
            ctx.roundRect(boxX, boxY, boxW, 30, 8);
            ctx.fillStyle = microView ? "rgba(14, 116, 144, 0.88)" : "rgba(224, 242, 254, 0.95)";
            ctx.fill();
            ctx.strokeStyle = microView ? "#38bdf8" : "#7dd3fc";
            ctx.lineWidth = 1.2;
            ctx.stroke();

            ctx.fillStyle = microView ? "#f0f9ff" : "#0369a1";
            ctx.textAlign = "center";
            ctx.fillText(text, boxX + boxW / 2, boxY + 20);
            ctx.restore();
        }
    }

    // 更新右側雜質狀態表與教學提示
    function updateStatusAndTips() {
        const largeSettled = state.timeMin >= 11.5;
        const subStage = getAlumSubStage();

        // 1. 狀態表
        if (state.decantState === "done") {
            const bHasLarge = state.particles.some((p) => p.beaker === "B" && p.type === "large");
            const bSmallCount = state.particles.filter((p) => p.beaker === "B" && p.type === "small").length;

            ui.stLarge.innerHTML = bHasLarge
                ? '<span class="pill pill-no">✗ 傾析過早，仍有沙粒</span>'
                : '<span class="pill pill-yes">✓ 已成功移除</span>';

            if (bSmallCount <= RESIDUAL_SMALL_COUNT + 3) {
                ui.stSmall.innerHTML = '<span class="pill pill-partial">△ 移除大部分（仍有少量）</span>';
            } else {
                ui.stSmall.innerHTML = '<span class="pill pill-no">✗ 仍大量懸浮水中</span>';
            }
        } else {
            ui.stLarge.innerHTML = largeSettled
                ? '<span class="pill pill-yes">✓ 已沉至底部</span>'
                : state.timeMin > 0.5
                    ? '<span class="pill pill-wait">⏳ 正在自然下沉…</span>'
                    : '<span class="pill pill-wait">尚未靜置</span>';

            if (subStage === "settled") {
                ui.stSmall.innerHTML = '<span class="pill pill-partial">△ 大部分沉底（少量懸浮）</span>';
            } else if (subStage === "drop") {
                ui.stSmall.innerHTML = '<span class="pill pill-wait">✨ 明礬落水分散中…</span>';
            } else if (subStage === "floc") {
                ui.stSmall.innerHTML = '<span class="pill pill-wait">🫧 幼泥黏合結塊中…</span>';
            } else if (subStage === "sink") {
                ui.stSmall.innerHTML = '<span class="pill pill-wait">⬇️ 凝絮團塊沉底中…</span>';
            } else {
                ui.stSmall.innerHTML = '<span class="pill pill-no">✗ 仍懸浮水中</span>';
            }
        }

        ui.stSoluble.innerHTML = '<span class="pill pill-no">✗ 仍溶解水中</span>';
        ui.stMicrobe.innerHTML = '<span class="pill pill-no">✗ 仍在水中游動</span>';

        // 2. 動態教學提示
        if (state.decantState === "done") {
            const bHasLarge = state.particles.some((p) => p.beaker === "B" && p.type === "large");
            const bSmallCount = state.particles.filter((p) => p.beaker === "B" && p.type === "small").length;

            if (bHasLarge) {
                setTip(
                    "<strong>⚠️ 傾析得太早了！</strong>" +
                    "靜置時間不足，部分較大的不可溶雜質尚未沉底便隨水倒進燒杯 B。請按「重置」並靜置至 15 分鐘後再試。"
                );
            } else if (bSmallCount <= RESIDUAL_SMALL_COUNT + 3) {
                setTip(
                    "<strong>🔎 思考問題：用了明礬，就可以省去過濾嗎？</strong>" +
                    "燒杯 B 的水比沒加明礬時清澈得多，但細看仍帶輕微淡霧——因為仍有<strong>少量微細不可溶雜質</strong>沒有沉底！開啟<strong>「🔬 顯微透視鏡」</strong>更能看到食鹽與微生物依然存在，因此之後必須進行<strong>過濾法</strong>與進一步淨化。",
                    "teal"
                );
            } else {
                setTip(
                    "<strong>💡 自然沉積傾析完成！</strong>" +
                    "較大的沙粒已留在燒杯 A 的混濁底層成為沉積物，但燒杯 B 的水依然混濁，因為<strong>較小的不可溶雜質</strong>不會自然下沉。可按重置並於 15 分鐘後試試<strong>「加入明礬」</strong>！"
                );
            }
        } else if (state.alumAdded && state.timeMin >= 15) {
            if (subStage === "drop") {
                setTip(
                    "<strong>✨ 明礬步驟 1：落入水中並分散</strong>" +
                    "白色明礬晶體正灑入燒杯並溶解分散到水體中，準備接觸懸浮的幼泥。",
                    "blue"
                );
            } else if (subStage === "floc") {
                setTip(
                    "<strong>🫧 明礬步驟 2：幼泥黏合結塊（凝絮）</strong>" +
                    "觀察微觀畫面！明礬將多顆細小的幼泥黏合聚成較大、較重的團塊。",
                    "blue"
                );
            } else if (subStage === "sink") {
                setTip(
                    "<strong>⬇️ 明礬步驟 3：凝絮團塊加速沉底</strong>" +
                    "結塊後的幼泥變重並沉向杯底；但留意水中仍有約兩成最微細的幼泥未結塊，繼續懸浮。",
                    "blue"
                );
            } else {
                setTip(
                    "<strong>✅ 30 分鐘明礬沉降完成！</strong>" +
                    "大部分幼泥已隨明礬沉底，但仍有少量細微雜質懸浮（所以濾水廠在沉澱後仍需過濾）。現在可點擊<strong>「🫗 進行傾析」</strong>對比燒杯 A 與燒杯 B！",
                    "teal"
                );
            }
        } else if (state.timeMin >= 15 && !state.alumAdded) {
            if (state.timeMin >= 28) {
                setTip(
                    "<strong>🧪 對照觀察（30 分鐘未加明礬）：</strong>" +
                    "即使多等了一倍時間，較小的幼泥依然不會自然下沉！現在仍可點擊<strong>「✨ 加入明礬」</strong>，系統會由 15 分鐘起為你演示明礬如何協助幼泥結塊沉底。"
                );
            } else {
                setTip(
                    "<strong>⏸ 已靜置 15 分鐘：較大的不可溶雜質已沉底！</strong>" +
                    "但幼泥仍然懸浮水中。你現在有三個選擇：① 按<strong>「✨ 加入明礬」</strong>觀察 15–30 分鐘的結塊沉降；② 按「繼續靜置」證明不加明礬幼泥仍不會沉；③ 直接按「進行傾析」。",
                    "blue"
                );
            }
        } else {
            setTip(
                "<strong>💡 階段一（0–15 分鐘：自然沉積）</strong>" +
                "按下「開始靜置」或拖動時間滑桿，觀察哪一種雜質會自然沉到燒杯底部。待靜置至 15 分鐘後，將解鎖「加入明礬」實驗！"
            );
        }
    }

    // 同步控制列按鈕與分段標尺狀態
    function syncControlsUI() {
        const locked = state.decantState !== "idle";
        const canAddAlum = !locked && !state.alumAdded && state.timeMin >= 15;

        ui.playBtn.disabled = locked;
        ui.timeSlider.disabled = locked;
        ui.decantBtn.disabled = locked;
        ui.alumBtn.disabled = !canAddAlum;

        // 15 分鐘自動暫停時，讓明礬按鈕閃動吸引學生注意
        ui.alumBtn.classList.toggle("pulse-highlight", canAddAlum && !state.isPlaying && state.timeMin < 16);

        if (state.isPlaying) {
            ui.playBtn.innerHTML = '⏸ 暫停 <span class="en">Pause</span>';
        } else if (state.timeMin >= 15 && state.timeMin < 30 && !state.alumAdded) {
            ui.playBtn.innerHTML = '▶ 繼續靜置（不加明礬） <span class="en">Continue</span>';
        } else {
            ui.playBtn.innerHTML = '▶ 開始靜置 <span class="en">Start</span>';
        }

        if (state.alumAdded) {
            ui.alumBtn.innerHTML = '✅ 已加入明礬 <span class="en">Alum Added</span>';
        } else if (state.timeMin < 15) {
            ui.alumBtn.innerHTML = '🔒 加入明礬（15分後解鎖） <span class="en">Alum</span>';
        } else {
            ui.alumBtn.innerHTML = '✨ 加入明礬 <span class="en">Add Alum</span>';
        }

        // 分段標尺與階段標籤
        ui.seg1.classList.toggle("active-seg", state.timeMin <= 15);
        ui.seg2.classList.toggle("active-seg", state.timeMin > 15 || state.alumAdded);

        if (state.alumAdded && state.timeMin >= 15) {
            ui.phaseChip.textContent = "目前階段：15–30 分鐘（明礬輔助沉積）";
            ui.phaseChip.className = "phase-chip phase-alum";
        } else if (state.timeMin > 15) {
            ui.phaseChip.textContent = "目前階段：15–30 分鐘（無明礬對照）";
            ui.phaseChip.className = "phase-chip";
        } else {
            ui.phaseChip.textContent = "目前階段：0–15 分鐘（自然沉積）";
            ui.phaseChip.className = "phase-chip";
        }
    }

    // 掛載模組一 UI
    function mount(controlsEl, statusTbodyEl) {
        controlsEl.innerHTML = `
      <div class="slider-block">
        <div class="slider-header">
          <div class="slider-label">
            ⏱️ 靜置時間：<span id="m1TimeDisplay" class="time-value">0.0</span> / 30.0 分鐘
          </div>
          <span id="m1PhaseChip" class="phase-chip">目前階段：0–15 分鐘（自然沉積）</span>
        </div>
        <input id="m1TimeSlider" type="range" min="0" max="30" step="0.5" value="0" />
        <div class="timeline-scale">
          <div id="m1Seg1" class="scale-seg active-seg">
            <span>0–15 分：自然沉積</span>
            <span>大雜質沉底</span>
          </div>
          <div id="m1Seg2" class="scale-seg">
            <span>15–30 分：明礬實驗區</span>
            <span>大部分幼泥結塊沉底</span>
          </div>
        </div>
      </div>

      <div class="btn-group">
        <button id="m1PlayBtn" class="btn btn-primary">▶ 開始靜置 <span class="en">Start</span></button>
        <button id="m1AlumBtn" class="btn btn-alum" disabled>🔒 加入明礬（15分後解鎖）</button>
        <button id="m1DecantBtn" class="btn btn-decant">🫗 進行傾析 <span class="en">Decant</span></button>
        <button id="m1ResetBtn" class="btn btn-reset">↺ 重置 <span class="en">Reset</span></button>
      </div>
    `;

        statusTbodyEl.innerHTML = `
      <tr><td>較大的不可溶雜質</td><td id="m1StLarge"></td></tr>
      <tr><td>較小的不可溶雜質</td><td id="m1StSmall"></td></tr>
      <tr><td>可溶雜質</td><td id="m1StSoluble"></td></tr>
      <tr><td>微生物</td><td id="m1StMicrobe"></td></tr>
    `;

        ui = {
            timeDisplay: document.getElementById("m1TimeDisplay"),
            timeSlider: document.getElementById("m1TimeSlider"),
            phaseChip: document.getElementById("m1PhaseChip"),
            seg1: document.getElementById("m1Seg1"),
            seg2: document.getElementById("m1Seg2"),
            playBtn: document.getElementById("m1PlayBtn"),
            alumBtn: document.getElementById("m1AlumBtn"),
            decantBtn: document.getElementById("m1DecantBtn"),
            resetBtn: document.getElementById("m1ResetBtn"),
            stLarge: document.getElementById("m1StLarge"),
            stSmall: document.getElementById("m1StSmall"),
            stSoluble: document.getElementById("m1StSoluble"),
            stMicrobe: document.getElementById("m1StMicrobe"),
        };

        // 綁定事件
        ui.playBtn.addEventListener("click", () => {
            if (state.timeMin >= 30) {
                state.timeMin = state.alumAdded ? 15 : 0;
                if (!state.alumAdded) state.pausedAt15 = false;
            }
            state.isPlaying = !state.isPlaying;
            syncControlsUI();
        });

        ui.timeSlider.addEventListener("input", () => {
            state.timeMin = parseFloat(ui.timeSlider.value);
            ui.timeDisplay.textContent = state.timeMin.toFixed(1);
            if (state.timeMin >= 15) state.pausedAt15 = true;
            syncControlsUI();
        });

        ui.alumBtn.addEventListener("click", () => {
            if (state.alumAdded || state.decantState !== "idle" || state.timeMin < 15) return;
            state.alumAdded = true;
            // 若學生已先拉超過 15.5 分鐘，自動從 15.0 分鐘開始播放完整明礬三階段動畫
            if (state.timeMin > 15.5) {
                state.timeMin = 15.0;
                ui.timeSlider.value = "15.0";
                ui.timeDisplay.textContent = "15.0";
            }
            state.isPlaying = true;
            syncControlsUI();
        });

        ui.decantBtn.addEventListener("click", () => {
            if (state.decantState !== "idle") return;
            state.isPlaying = false;
            state.decantState = "pouring";
            state.decantProg = 0;
            syncControlsUI();
        });

        ui.resetBtn.addEventListener("click", resetSimulation);

        initSimulation();
        syncControlsUI();
        updateStatusAndTips();
    }

    function resetSimulation() {
        state.isPlaying = false;
        state.timeMin = 0;
        state.pausedAt15 = false;
        state.alumAdded = false;
        state.decantState = "idle";
        state.decantProg = 0;
        ui.timeSlider.value = "0";
        ui.timeDisplay.textContent = "0.0";
        initSimulation();
        syncControlsUI();
        updateStatusAndTips();
    }

    // 註冊模組一至全域引擎
    window.WaterApp.registerModule({
        id: "mod1",
        titleZh: "模組一：沉積法實驗",
        titleEn: "Sedimentation Lab",
        statusTitle: "上層水／傾析水雜質檢查",
        mount,
        unmount() {
            state.isPlaying = false;
        },
        update,
        render,
        onGlobalStateChange() { },
    });
})();