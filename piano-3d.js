(function (root) {
  "use strict";

  var THREE_URL = "./vendor/three.module.min.js";

  var WHITE_LEN = 5.65;
  var WHITE_H = 0.62;
  var WHITE_W = 0.91;
  var BLACK_LEN = 3.55;
  var BLACK_H = 0.48;
  var BLACK_W = 0.54;

  var HIGHWAY_Z_START = -0.52;
  var HIGHWAY_LEN = 22.0;
  var HIGHWAY_Y_BASE = 0.88;
  var HIGHWAY_SLOPE = 0.14; // gentle upward tilt for cinematic depth
  var LOOKAHEAD_BEATS = 8.0;

  var THEMES = {
    light: {
      bgTop: "#eae5da",
      bgBottom: "#f5f2eb",
      sceneBg: 0xede9df,
      fogColor: 0xede9df,
      caseColor: 0x261d18,
      caseRoughness: 0.28,
      cheekColor: 0x221a15,
      feltColor: 0x8a1c24,
      brassColor: 0xc9a66b,
      whiteKey: 0xfcfaf4,
      whiteSide: 0xe6e1d5,
      blackKey: 0x1d1c1b,
      highwayBg: 0x20232b,
      highwayOpacity: 0.92,
      laneDivider: 0x3b4150,
      barLine: 0x64748b,
      beatLine: 0x333a48,
      hitLine: 0x94a3b8,
      rhColor: 0x2563eb,
      rhEmissive: 0x1d4ed8,
      lhColor: 0xd97706,
      lhEmissive: 0xb45309,
      userColor: 0x2563eb,
      waitColor: 0x10b981,
      ambientColor: 0xfff8ee,
      ambientInt: 1.05,
      keyLightColor: 0xfff5e4,
      keyLightInt: 1.75,
      fillLightColor: 0xdbeafe,
      fillLightInt: 0.85,
      rimLightColor: 0xffe8c8,
      rimLightInt: 0.65,
      deckColor: 0xe2ddd2,
      labelWhite: "#38342e",
      labelBlack: "#f6f4ef",
      labelMiddleC: "#2563eb",
      barText: "rgba(255,255,255,0.72)"
    },
    dark: {
      bgTop: "#101114",
      bgBottom: "#18191e",
      sceneBg: 0x131418,
      fogColor: 0x131418,
      caseColor: 0x111115,
      caseRoughness: 0.20,
      cheekColor: 0x15151a,
      feltColor: 0x7f1d1d,
      brassColor: 0xd4b275,
      whiteKey: 0xf0ede6,
      whiteSide: 0xd4cfc4,
      blackKey: 0x151519,
      highwayBg: 0x0d0e13,
      highwayOpacity: 0.96,
      laneDivider: 0x262936,
      barLine: 0x4b5568,
      beatLine: 0x232734,
      hitLine: 0x60a5fa,
      rhColor: 0x3b82f6,
      rhEmissive: 0x2563eb,
      lhColor: 0xf59e0b,
      lhEmissive: 0xd97706,
      userColor: 0x3b82f6,
      waitColor: 0x34d399,
      ambientColor: 0xdde7ff,
      ambientInt: 0.72,
      keyLightColor: 0xfff3de,
      keyLightInt: 1.95,
      fillLightColor: 0x93c5fd,
      fillLightInt: 0.80,
      rimLightColor: 0x60a5fa,
      rimLightInt: 0.95,
      deckColor: 0x17181d,
      labelWhite: "#2a2722",
      labelBlack: "#efeeec",
      labelMiddleC: "#3b82f6",
      barText: "rgba(239,238,236,0.68)"
    }
  };

  function clamp(v, lo, hi) {
    return v < lo ? lo : (v > hi ? hi : v);
  }

  function createBeveledRectGeo(THREE, width, height, length, bevel) {
    var hw = width / 2 - bevel;
    var hh = height / 2 - bevel;
    var s = new THREE.Shape();
    s.moveTo(-hw, -hh);
    s.lineTo(hw, -hh);
    s.lineTo(hw, hh);
    s.lineTo(-hw, hh);
    s.closePath();

    var geo = new THREE.ExtrudeGeometry(s, {
      depth: Math.max(0.05, length - bevel * 2),
      bevelEnabled: true,
      bevelThickness: bevel,
      bevelSize: bevel,
      bevelSegments: 2,
      curveSegments: 2
    });
    // Shift so hinge back is at z = 0 and key extends to +z = length, y centered at 0
    geo.translate(0, 0, bevel);
    return geo;
  }

  // Sculpted grand-piano black key geometry: slightly narrower top + tapered sloped front lip
  function createBlackKeyGeo(THREE) {
    var geo = new THREE.BoxGeometry(BLACK_W, BLACK_H, BLACK_LEN, 1, 1, 1);
    var pos = geo.attributes.position;
    var i;
    for (i = 0; i < pos.count; i++) {
      var x = pos.getX(i);
      var y = pos.getY(i);
      var z = pos.getZ(i);
      // Taper top narrower like a real ebony sharp key
      if (y > 0) {
        pos.setX(i, x * 0.80);
        // Sloped front nose
        if (z > 0) {
          pos.setZ(i, z - 0.24);
        }
      }
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
    // Place hinge at z = 0, bottom resting at y = 0
    geo.translate(0, BLACK_H / 2, BLACK_LEN / 2);
    return geo;
  }

  function createRoundedNoteBarGeo(THREE) {
    // Unit bar of width 1, height 1, depth 1 with subtle chamfered top edges
    var s = new THREE.Shape();
    var r = 0.16;
    var w = 0.5;
    var h = 0.5;
    s.moveTo(-w + r, -h);
    s.lineTo(w - r, -h);
    s.quadraticCurveTo(w, -h, w, -h + r);
    s.lineTo(w, h - r);
    s.quadraticCurveTo(w, h, w - r, h);
    s.lineTo(-w + r, h);
    s.quadraticCurveTo(-w, h, -w, h - r);
    s.lineTo(-w, -h + r);
    s.quadraticCurveTo(-w, -h, -w + r, -h);

    var geo = new THREE.ExtrudeGeometry(s, {
      depth: 1.0,
      bevelEnabled: false,
      curveSegments: 3
    });
    // Center along Z around 0 so scaling Z scales cleanly from center
    geo.translate(0, 0, -0.5);
    return geo;
  }

  // Build procedural studio lightbox environment for realistic lacquer/ivory reflections
  function buildStudioEnvMap(THREE, renderer, isDark) {
    try {
      var pmrem = new THREE.PMREMGenerator(renderer);
      var envScene = new THREE.Scene();
      envScene.background = new THREE.Color(isDark ? 0x101218 : 0xeae5db);

      var topPanel = new THREE.Mesh(
        new THREE.PlaneGeometry(32, 18),
        new THREE.MeshBasicMaterial({ color: isDark ? 0xfff3de : 0xffffff, side: THREE.DoubleSide })
      );
      topPanel.position.set(0, 14, 2);
      topPanel.rotation.x = Math.PI / 2;
      envScene.add(topPanel);

      var leftPanel = new THREE.Mesh(
        new THREE.PlaneGeometry(18, 12),
        new THREE.MeshBasicMaterial({ color: isDark ? 0x3b82f6 : 0xfef3c7, side: THREE.DoubleSide })
      );
      leftPanel.position.set(-18, 6, 0);
      leftPanel.rotation.y = Math.PI / 2;
      envScene.add(leftPanel);

      var rightPanel = new THREE.Mesh(
        new THREE.PlaneGeometry(18, 12),
        new THREE.MeshBasicMaterial({ color: isDark ? 0x93c5fd : 0xdbeafe, side: THREE.DoubleSide })
      );
      rightPanel.position.set(18, 6, 0);
      rightPanel.rotation.y = -Math.PI / 2;
      envScene.add(rightPanel);

      var rt = pmrem.fromScene(envScene, 0.04);
      pmrem.dispose();
      topPanel.geometry.dispose();
      leftPanel.geometry.dispose();
      rightPanel.geometry.dispose();
      return rt;
    } catch (err) {
      return null;
    }
  }

  // =========================================================================
  // 2.5D Canvas Fallback Renderer (seamless if WebGL is unavailable)
  // =========================================================================
  function createFallback25D(container, Engine, layout, callbacks) {
    var canvas = document.createElement("canvas");
    canvas.className = "studio-canvas-25d";
    canvas.style.width = "100%";
    canvas.style.height = "100%";
    canvas.style.display = "block";
    canvas.style.touchAction = "none";
    container.appendChild(canvas);

    var ctx = canvas.getContext("2d");
    var width = 640;
    var height = 360;
    var dpr = 1;
    var theme = "light";
    var cameraMode = "player";
    var win = Engine.createOctaveWindow("4oct");
    var labelMode = "ag";
    var tonic = "C";
    var preferFlats = false;
    var keyStates = {};
    var visibleNotes = [];
    var currentBeat = 0;
    var beatsPerBar = 4;
    var activePointers = new Map();
    var keyRects = []; // { midi, isBlack, x, y, w, h }

    function resize() {
      var rect = container.getBoundingClientRect();
      width = Math.max(100, Math.round(rect.width || 640));
      height = Math.max(100, Math.round(rect.height || 340));
      dpr = Math.min(2, root.devicePixelRatio || 1);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      render(0.016);
    }

    function hitTest(clientX, clientY) {
      var rect = canvas.getBoundingClientRect();
      var px = clientX - rect.left;
      var py = clientY - rect.top;
      var i;
      // Check black keys first
      for (i = 0; i < keyRects.length; i++) {
        var k = keyRects[i];
        if (!k.isBlack) continue;
        if (px >= k.x && px <= k.x + k.w && py >= k.y && py <= k.y + k.h) return k.midi;
      }
      for (i = 0; i < keyRects.length; i++) {
        var w = keyRects[i];
        if (w.isBlack) continue;
        if (px >= w.x && px <= w.x + w.w && py >= w.y && py <= w.y + w.h) return w.midi;
      }
      return null;
    }

    canvas.addEventListener("pointerdown", function (ev) {
      ev.preventDefault();
      try { canvas.setPointerCapture(ev.pointerId); } catch (e) {}
      var midi = hitTest(ev.clientX, ev.clientY);
      if (midi !== null) {
        activePointers.set(ev.pointerId, midi);
        if (callbacks.onKeyDown) callbacks.onKeyDown(midi, 0.85, "touch");
      }
    });
    canvas.addEventListener("pointermove", function (ev) {
      if (!activePointers.has(ev.pointerId)) return;
      ev.preventDefault();
      var prev = activePointers.get(ev.pointerId);
      var midi = hitTest(ev.clientX, ev.clientY);
      if (midi !== prev) {
        if (prev !== null && callbacks.onKeyUp) callbacks.onKeyUp(prev, "touch");
        activePointers.set(ev.pointerId, midi);
        if (midi !== null && callbacks.onKeyDown) callbacks.onKeyDown(midi, 0.82, "touch");
      }
    });
    function endPtr(ev) {
      if (!activePointers.has(ev.pointerId)) return;
      var prev = activePointers.get(ev.pointerId);
      activePointers.delete(ev.pointerId);
      if (prev !== null && callbacks.onKeyUp) callbacks.onKeyUp(prev, "touch");
    }
    canvas.addEventListener("pointerup", endPtr);
    canvas.addEventListener("pointercancel", endPtr);

    function drawRoundRect(x, y, w, h, r) {
      var rad = Math.min(r, w / 2, h / 2);
      ctx.beginPath();
      ctx.moveTo(x + rad, y);
      ctx.lineTo(x + w - rad, y);
      ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
      ctx.lineTo(x + w, y + h - rad);
      ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
      ctx.lineTo(x + rad, y + h);
      ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
      ctx.lineTo(x, y + rad);
      ctx.quadraticCurveTo(x, y, x + rad, y);
      ctx.closePath();
    }

    function render(dt) {
      if (!ctx) return;
      var T = THEMES[theme] || THEMES.light;
      ctx.save();
      ctx.scale(dpr, dpr);

      // Background studio gradient
      var grad = ctx.createLinearGradient(0, 0, 0, height);
      grad.addColorStop(0, T.bgTop);
      grad.addColorStop(1, T.bgBottom);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);

      var bounds = Engine.windowBoundsX(layout, win);
      var padX = Math.max(8, width * 0.02);
      var usableW = width - padX * 2;
      var scaleX = usableW / bounds.span;

      var keyRatio = cameraMode === "overhead" ? 0.50 : (cameraMode === "side" ? 0.42 : 0.44);
      var keyH = Math.round(height * keyRatio);
      var fallboardH = 14;
      var keyY = height - keyH - 8;
      var highwayTop = 10;
      var highwayBottom = keyY - fallboardH;
      var highwayH = Math.max(40, highwayBottom - highwayTop);

      // Highway dark studio pane
      drawRoundRect(padX, highwayTop, usableW, highwayH, 10);
      ctx.fillStyle = theme === "dark" ? "#0d0e13" : "#1f232c";
      ctx.fill();

      // Beat & bar gridlines
      var firstGrid = Math.floor(currentBeat);
      var maxGrid = Math.ceil(currentBeat + LOOKAHEAD_BEATS);
      var b;
      for (b = firstGrid; b <= maxGrid; b++) {
        var off = b - currentBeat;
        if (off < 0 || off > LOOKAHEAD_BEATS) continue;
        var gy = highwayBottom - (off / LOOKAHEAD_BEATS) * highwayH;
        var isBar = b % beatsPerBar === 0;
        ctx.strokeStyle = isBar ? "rgba(148,163,184,0.42)" : "rgba(148,163,184,0.14)";
        ctx.lineWidth = isBar ? 1.4 : 1;
        ctx.beginPath();
        ctx.moveTo(padX + 4, gy);
        ctx.lineTo(padX + usableW - 4, gy);
        ctx.stroke();
        if (isBar && b >= 0) {
          ctx.fillStyle = T.barText;
          ctx.font = "600 10px 'Encode Sans', sans-serif";
          ctx.fillText("Bar " + (Math.floor(b / beatsPerBar) + 1), padX + 8, gy - 4);
        }
      }

      // Falling notes
      ctx.save();
      drawRoundRect(padX, highwayTop, usableW, highwayH, 10);
      ctx.clip();
      var i;
      for (i = 0; i < visibleNotes.length; i++) {
        var note = visibleNotes[i];
        var kd = layout.byMidi[note.midi];
        if (!kd) continue;
        var nx = padX + (kd.x - bounds.left) * scaleX;
        var nw = Math.max(4, (kd.isBlack ? BLACK_W : WHITE_W * 0.86) * scaleX);
        var yBot = highwayBottom - (note.startOffset / LOOKAHEAD_BEATS) * highwayH;
        var yTop = highwayBottom - (note.endOffset / LOOKAHEAD_BEATS) * highwayH;
        var nh = Math.max(6, yBot - yTop);
        var color = note.isWaiting
          ? (theme === "dark" ? "#34d399" : "#10b981")
          : (note.hand === "L"
            ? (theme === "dark" ? "#f59e0b" : "#d97706")
            : (theme === "dark" ? "#3b82f6" : "#2563eb"));
        drawRoundRect(nx - nw / 2, yTop, nw, nh, 4);
        ctx.fillStyle = color;
        ctx.fill();
        if (note.isActive || note.isWaiting) {
          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
      }
      ctx.restore();

      // Fallboard + brass inlay + burgundy felt strip
      ctx.fillStyle = theme === "dark" ? "#111115" : "#261d18";
      ctx.fillRect(padX, highwayBottom, usableW, fallboardH);
      ctx.fillStyle = "#c9a66b";
      ctx.fillRect(padX, highwayBottom + 2, usableW, 1.5);
      ctx.fillStyle = "#8a1c24";
      ctx.fillRect(padX, highwayBottom + fallboardH - 3, usableW, 3);

      // Update key press damping & draw keys
      keyRects = [];
      var whiteKeys = [];
      var blackKeys = [];
      for (i = 0; i < layout.keys.length; i++) {
        var key = layout.keys[i];
        if (key.x + 0.6 < bounds.left || key.x - 0.6 > bounds.right) continue;
        if (key.isBlack) blackKeys.push(key);
        else whiteKeys.push(key);
      }

      var damp = 1 - Math.exp(-(dt || 0.016) * 24);
      function drawKeys(list, isBlack) {
        var j;
        for (j = 0; j < list.length; j++) {
          var k = list[j];
          var st = keyStates[k.midi] || { target: 0, press: 0, role: null };
          st.press += (st.target - st.press) * damp;
          keyStates[k.midi] = st;

          var kx = padX + (k.x - bounds.left) * scaleX;
          var kw = (isBlack ? BLACK_W : WHITE_W) * scaleX;
          var kh = isBlack ? keyH * 0.62 : keyH;
          var depress = st.press * (isBlack ? 3 : 5);
          var rx = kx - kw / 2;
          var ry = keyY + depress;

          keyRects.push({ midi: k.midi, isBlack: isBlack, x: rx, y: keyY, w: kw, h: kh });

          var activeFill = null;
          if (st.role === "wait") activeFill = theme === "dark" ? "#34d399" : "#10b981";
          else if (st.press > 0.05) {
            if (st.role === "L") activeFill = theme === "dark" ? "#f59e0b" : "#d97706";
            else activeFill = theme === "dark" ? "#3b82f6" : "#2563eb";
          }

          drawRoundRect(rx, ry, kw, kh - depress * 0.3, isBlack ? 3 : 4);
          if (isBlack) {
            ctx.fillStyle = activeFill || (theme === "dark" ? "#16161b" : "#1d1c1b");
            ctx.fill();
            ctx.strokeStyle = "rgba(255,255,255,0.12)";
            ctx.lineWidth = 1;
            ctx.stroke();
          } else {
            ctx.fillStyle = activeFill || (theme === "dark" ? "#f0ede6" : "#fcfaf4");
            ctx.fill();
            ctx.strokeStyle = theme === "dark" ? "rgba(0,0,0,0.45)" : "rgba(13,11,8,0.18)";
            ctx.lineWidth = 1;
            ctx.stroke();
          }

          var lbl = Engine.labelForKey(k.midi, labelMode, tonic, preferFlats);
          if (lbl && kw >= (isBlack ? 11 : 14)) {
            ctx.font = (k.midi === 60 ? "700 " : "600 ") + Math.min(11, Math.max(8, Math.floor(kw * 0.42))) + "px 'Encode Sans', sans-serif";
            ctx.textAlign = "center";
            ctx.textBaseline = "bottom";
            ctx.fillStyle = activeFill ? "#ffffff" : (k.midi === 60 ? T.labelMiddleC : (isBlack ? T.labelBlack : T.labelWhite));
            ctx.fillText(lbl, kx, ry + kh - (isBlack ? 6 : 8));
          }
        }
      }

      drawKeys(whiteKeys, false);
      drawKeys(blackKeys, true);
      ctx.restore();
    }

    resize();
    return {
      mode: "fallback-25d",
      setTheme: function (t) { theme = t === "dark" ? "dark" : "light"; },
      setCameraMode: function (m) { cameraMode = m; },
      setWindow: function (w) { win = w; },
      setLabelMode: function (m) { labelMode = m; },
      setTonic: function (t, flats) { tonic = t; preferFlats = !!flats; },
      setQwertyOctave: function () {},
      setKeyVisual: function (midi, pressed, vel, role) {
        if (!keyStates[midi]) keyStates[midi] = { target: 0, press: 0, role: null };
        keyStates[midi].target = pressed ? Math.max(0.45, vel || 0.8) : 0;
        keyStates[midi].role = pressed ? (role || "user") : (role === "wait" ? "wait" : null);
      },
      setWaitKeys: function (midis) {
        var m;
        for (m in keyStates) {
          if (keyStates[m].role === "wait" && keyStates[m].target === 0) keyStates[m].role = null;
        }
        var i;
        for (i = 0; i < midis.length; i++) {
          var id = midis[i];
          if (!keyStates[id]) keyStates[id] = { target: 0, press: 0, role: "wait" };
          if (keyStates[id].target === 0) keyStates[id].role = "wait";
        }
      },
      setFallingNotes: function (notes, beat, bpb) {
        visibleNotes = notes || [];
        currentBeat = beat || 0;
        beatsPerBar = bpb || 4;
      },
      resize: resize,
      render: render,
      dispose: function () {
        if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
      }
    };
  }

  // =========================================================================
  // Three.js WebGL 3D Studio Piano Renderer
  // =========================================================================
  function createWebGL3D(THREE, container, Engine, layout, callbacks) {
    var renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      preserveDrawingBuffer: true,
      powerPreference: "high-performance"
    });
    renderer.setPixelRatio(Math.min(2, root.devicePixelRatio || 1));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.className = "studio-canvas-webgl";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.domElement.style.display = "block";
    renderer.domElement.style.touchAction = "none";
    container.appendChild(renderer.domElement);

    // Pixel-sharp 2D HUD overlay for retina key labels & bar markers
    var hudCanvas = document.createElement("canvas");
    hudCanvas.className = "studio-canvas-hud";
    hudCanvas.style.position = "absolute";
    hudCanvas.style.inset = "0";
    hudCanvas.style.width = "100%";
    hudCanvas.style.height = "100%";
    hudCanvas.style.pointerEvents = "none";
    container.appendChild(hudCanvas);
    var hudCtx = hudCanvas.getContext("2d");

    var scene = new THREE.Scene();
    var camera = new THREE.PerspectiveCamera(36, 16 / 9, 0.2, 260);

    var theme = "light";
    var cameraMode = "player";
    var win = Engine.createOctaveWindow("4oct");
    var labelMode = "ag";
    var tonic = "C";
    var preferFlats = false;
    var qwertyOctave = 3;
    var envRT = null;
    var width = 640;
    var height = 360;
    var dpr = 1;
    var waitMidiSet = {};
    var pulseClock = 0;

    // Smooth camera spring targets
    var camPosCur = new THREE.Vector3(0, 12, 16);
    var camTargetCur = new THREE.Vector3(0, 0.3, -2.0);
    var camPosGoal = new THREE.Vector3(0, 12, 16);
    var camTargetGoal = new THREE.Vector3(0, 0.3, -2.0);
    var camFovGoal = 36;
    var cameraInitialized = false;

    // Lights
    var hemiLight = new THREE.HemisphereLight(0xfff8ee, 0xd8d2c6, 1.0);
    scene.add(hemiLight);

    var keyLight = new THREE.DirectionalLight(0xfff5e4, 1.75);
    keyLight.position.set(10, 22, 16);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.left = -32;
    keyLight.shadow.camera.right = 32;
    keyLight.shadow.camera.top = 18;
    keyLight.shadow.camera.bottom = -18;
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 65;
    keyLight.shadow.bias = -0.0008;
    scene.add(keyLight);

    var fillLight = new THREE.DirectionalLight(0xdbeafe, 0.85);
    fillLight.position.set(-16, 14, 10);
    scene.add(fillLight);

    var rimLight = new THREE.DirectionalLight(0xffe8c8, 0.65);
    rimLight.position.set(0, 10, -24);
    scene.add(rimLight);

    // Studio surface deck beneath the piano
    var deckMat = new THREE.MeshStandardMaterial({ color: 0xe2ddd2, roughness: 0.88, metalness: 0.02 });
    var deck = new THREE.Mesh(new THREE.PlaneGeometry(140, 80), deckMat);
    deck.rotation.x = -Math.PI / 2;
    deck.position.set(0, -0.58, 0);
    deck.receiveShadow = true;
    scene.add(deck);

    // Piano chassis (keybed, fallboard, brass inlay, felt strip, cheek blocks, keyslip)
    var totalSpan = layout.maxX - layout.minX;
    var caseMat = new THREE.MeshStandardMaterial({ color: 0x261d18, roughness: 0.24, metalness: 0.16 });
    var cheekMat = new THREE.MeshStandardMaterial({ color: 0x221a15, roughness: 0.26, metalness: 0.14 });
    var feltMat = new THREE.MeshStandardMaterial({ color: 0x8a1c24, roughness: 0.94, metalness: 0.0 });
    var brassMat = new THREE.MeshStandardMaterial({ color: 0xc9a66b, roughness: 0.24, metalness: 0.86 });

    // Under-keybed structural body
    var bedMesh = new THREE.Mesh(new THREE.BoxGeometry(totalSpan + 2.8, 0.72, WHITE_LEN + 1.8), caseMat);
    bedMesh.position.set(0, -0.34, WHITE_LEN / 2 - 0.1);
    bedMesh.receiveShadow = true;
    scene.add(bedMesh);

    // Front keyslip lip
    var slipMesh = new THREE.Mesh(new THREE.BoxGeometry(totalSpan + 2.8, 0.36, 0.38), caseMat);
    slipMesh.position.set(0, -0.05, WHITE_LEN + 0.24);
    slipMesh.castShadow = true;
    slipMesh.receiveShadow = true;
    scene.add(slipMesh);

    // Sculpted polished dark walnut / ebony fallboard rising behind keys
    var fallboardMesh = new THREE.Mesh(new THREE.BoxGeometry(totalSpan + 2.8, 1.38, 1.15), caseMat);
    fallboardMesh.position.set(0, 0.62, -0.58);
    fallboardMesh.castShadow = true;
    fallboardMesh.receiveShadow = true;
    scene.add(fallboardMesh);

    // Beveled fallboard cap
    var fallCap = new THREE.Mesh(new THREE.BoxGeometry(totalSpan + 2.8, 0.16, 1.24), caseMat);
    fallCap.position.set(0, 1.33, -0.58);
    scene.add(fallCap);

    // Warm satin brass trim strip across fallboard front
    var brassStrip = new THREE.Mesh(new THREE.BoxGeometry(totalSpan + 0.4, 0.055, 0.05), brassMat);
    brassStrip.position.set(0, 1.06, 0.005);
    scene.add(brassStrip);

    // Subtle crimson/burgundy felt strip tucked behind key pivots
    var feltStrip = new THREE.Mesh(new THREE.BoxGeometry(totalSpan + 0.2, 0.18, 0.24), feltMat);
    feltStrip.position.set(0, 0.62, 0.04);
    scene.add(feltStrip);

    // Left & right sculpted cheek blocks
    var cheekGeo = new THREE.BoxGeometry(1.35, 1.12, WHITE_LEN + 1.55);
    var leftCheek = new THREE.Mesh(cheekGeo, cheekMat);
    leftCheek.position.set(layout.minX - 0.72, 0.24, WHITE_LEN / 2 - 0.18);
    leftCheek.castShadow = true;
    leftCheek.receiveShadow = true;
    scene.add(leftCheek);

    var rightCheek = new THREE.Mesh(cheekGeo, cheekMat);
    rightCheek.position.set(layout.maxX + 0.72, 0.24, WHITE_LEN / 2 - 0.18);
    rightCheek.castShadow = true;
    rightCheek.receiveShadow = true;
    scene.add(rightCheek);

    // =========================================================================
    // 88 Sculpted 3D Keys (back-hinged pivots for physical depression)
    // =========================================================================
    var whiteKeyGeo = createBeveledRectGeo(THREE, WHITE_W, WHITE_H, WHITE_LEN, 0.045);
    var blackKeyGeo = createBlackKeyGeo(THREE);

    var keyMeshesWhite = [];
    var keyMeshesBlack = [];
    var keyObjects = {}; // midi -> { desc, pivot, mesh, mat, press, targetPress, role, anchor }

    var i;
    for (i = 0; i < layout.keys.length; i++) {
      var desc = layout.keys[i];
      var pivot = new THREE.Group();
      var mat;
      var mesh;

      if (!desc.isBlack) {
        pivot.position.set(desc.x, WHITE_H / 2, 0);
        mat = new THREE.MeshStandardMaterial({
          color: 0xfcfaf4,
          roughness: 0.20,
          metalness: 0.04,
          emissive: 0x000000,
          emissiveIntensity: 0
        });
        mesh = new THREE.Mesh(whiteKeyGeo, mat);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.userData = { midi: desc.midi, isBlack: false };
        pivot.add(mesh);
        keyMeshesWhite.push(mesh);
      } else {
        pivot.position.set(desc.x, WHITE_H - 0.02, 0);
        mat = new THREE.MeshStandardMaterial({
          color: 0x1d1c1b,
          roughness: 0.28,
          metalness: 0.16,
          emissive: 0x000000,
          emissiveIntensity: 0
        });
        mesh = new THREE.Mesh(blackKeyGeo, mat);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.userData = { midi: desc.midi, isBlack: true };
        pivot.add(mesh);
        keyMeshesBlack.push(mesh);
      }

      scene.add(pivot);
      keyObjects[desc.midi] = {
        desc: desc,
        pivot: pivot,
        mesh: mesh,
        mat: mat,
        press: 0,
        targetPress: 0,
        role: null,
        anchor: new THREE.Vector3(
          desc.x,
          desc.isBlack ? WHITE_H + BLACK_H + 0.03 : WHITE_H + 0.03,
          desc.isBlack ? BLACK_LEN * 0.72 : WHITE_LEN * 0.84
        )
      };
    }

    // =========================================================================
    // 3D Falling-Notes Highway (glass lane + octave guides + beat/bar grid + note pool)
    // =========================================================================
    var highwayGroup = new THREE.Group();
    highwayGroup.position.set(0, HIGHWAY_Y_BASE, HIGHWAY_Z_START);
    // Tilt gently upward toward back (-Z) so highway reads cinematically in Player POV
    highwayGroup.rotation.x = HIGHWAY_SLOPE;
    scene.add(highwayGroup);

    var highwayMat = new THREE.MeshStandardMaterial({
      color: 0x20232b,
      roughness: 0.64,
      metalness: 0.08,
      transparent: true,
      opacity: 0.94
    });
    // Extend physical highway plane gracefully into the studio horizon fog while keeping active note mapping over HIGHWAY_LEN
    var highwayVisualLen = HIGHWAY_LEN + 26;
    var highwayPlane = new THREE.Mesh(new THREE.PlaneGeometry(totalSpan + 4.0, highwayVisualLen), highwayMat);
    highwayPlane.rotation.x = -Math.PI / 2;
    highwayPlane.position.set(0, 0, -highwayVisualLen / 2);
    highwayPlane.receiveShadow = true;
    highwayGroup.add(highwayPlane);

    // Subtle glowing strike / hit-line bar where notes meet keys
    var hitLineMat = new THREE.MeshBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.55 });
    var hitLineMesh = new THREE.Mesh(new THREE.BoxGeometry(totalSpan + 0.2, 0.04, 0.10), hitLineMat);
    hitLineMesh.position.set(0, 0.03, -0.05);
    highwayGroup.add(hitLineMesh);

    // Vertical subtle C-octave lane guides along the highway
    var laneDividerMat = new THREE.MeshBasicMaterial({ color: 0x3b4150, transparent: true, opacity: 0.45 });
    var laneGeo = new THREE.PlaneGeometry(0.04, highwayVisualLen);
    for (i = 0; i < layout.keys.length; i++) {
      var kd = layout.keys[i];
      if (!kd.isBlack && kd.pc === 0) {
        var guide = new THREE.Mesh(laneGeo, laneDividerMat);
        guide.rotation.x = -Math.PI / 2;
        guide.position.set(kd.x - 0.5, 0.015, -highwayVisualLen / 2);
        highwayGroup.add(guide);
      }
    }

    // Pool of horizontal beat & bar gridlines (scrolling smoothly with transport beat)
    var GRID_POOL = 20;
    var barLineMat = new THREE.MeshBasicMaterial({ color: 0x64748b, transparent: true, opacity: 0.55 });
    var beatLineMat = new THREE.MeshBasicMaterial({ color: 0x333a48, transparent: true, opacity: 0.35 });
    var gridGeo = new THREE.PlaneGeometry(totalSpan + 0.2, 0.06);
    var gridPool = [];
    for (i = 0; i < GRID_POOL; i++) {
      var gm = new THREE.Mesh(gridGeo, beatLineMat);
      gm.rotation.x = -Math.PI / 2;
      gm.visible = false;
      highwayGroup.add(gm);
      gridPool.push(gm);
    }

    // Pool of rounded 3D glowing falling note bars
    var NOTE_POOL = 180;
    var noteGeo = createRoundedNoteBarGeo(THREE);
    var rhNoteMat = new THREE.MeshStandardMaterial({
      color: 0x2563eb,
      emissive: 0x1d4ed8,
      emissiveIntensity: 0.38,
      roughness: 0.25,
      metalness: 0.12
    });
    var rhActiveMat = new THREE.MeshStandardMaterial({
      color: 0x60a5fa,
      emissive: 0x3b82f6,
      emissiveIntensity: 0.85,
      roughness: 0.18,
      metalness: 0.10
    });
    var lhNoteMat = new THREE.MeshStandardMaterial({
      color: 0xd97706,
      emissive: 0xb45309,
      emissiveIntensity: 0.36,
      roughness: 0.25,
      metalness: 0.12
    });
    var lhActiveMat = new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.85,
      roughness: 0.18,
      metalness: 0.10
    });
    var waitNoteMat = new THREE.MeshStandardMaterial({
      color: 0x34d399,
      emissive: 0x10b981,
      emissiveIntensity: 0.95,
      roughness: 0.18,
      metalness: 0.08
    });

    var notePool = [];
    for (i = 0; i < NOTE_POOL; i++) {
      var nm = new THREE.Mesh(noteGeo, rhNoteMat);
      nm.visible = false;
      nm.castShadow = false;
      highwayGroup.add(nm);
      notePool.push(nm);
    }

    var visibleNotes = [];
    var currentBeat = 0;
    var beatsPerBar = 4;

    function applyTheme(t) {
      theme = t === "dark" ? "dark" : "light";
      var T = THEMES[theme];
      scene.background = new THREE.Color(T.sceneBg);
      scene.fog = new THREE.Fog(T.fogColor, 55, 190);

      hemiLight.color.setHex(T.ambientColor);
      hemiLight.intensity = T.ambientInt;
      keyLight.color.setHex(T.keyLightColor);
      keyLight.intensity = T.keyLightInt;
      fillLight.color.setHex(T.fillLightColor);
      fillLight.intensity = T.fillLightInt;
      rimLight.color.setHex(T.rimLightColor);
      rimLight.intensity = T.rimLightInt;

      deckMat.color.setHex(T.deckColor);
      caseMat.color.setHex(T.caseColor);
      caseMat.roughness = T.caseRoughness;
      cheekMat.color.setHex(T.cheekColor);
      feltMat.color.setHex(T.feltColor);
      brassMat.color.setHex(T.brassColor);

      highwayMat.color.setHex(T.highwayBg);
      highwayMat.opacity = T.highwayOpacity;
      laneDividerMat.color.setHex(T.laneDivider);
      barLineMat.color.setHex(T.barLine);
      beatLineMat.color.setHex(T.beatLine);
      hitLineMat.color.setHex(T.hitLine);

      rhNoteMat.color.setHex(T.rhColor);
      rhNoteMat.emissive.setHex(T.rhEmissive);
      lhNoteMat.color.setHex(T.lhColor);
      lhNoteMat.emissive.setHex(T.lhEmissive);

      // Refresh base colors of all 88 keys
      var m;
      for (m in keyObjects) {
        if (!Object.prototype.hasOwnProperty.call(keyObjects, m)) continue;
        var ko = keyObjects[m];
        ko.mat.color.setHex(ko.desc.isBlack ? T.blackKey : T.whiteKey);
      }

      if (envRT) {
        envRT.dispose();
        envRT = null;
      }
      envRT = buildStudioEnvMap(THREE, renderer, theme === "dark");
      if (envRT) scene.environment = envRT.texture;
    }

    var freeYaw = 0.34;
    var freePitch = 0.0;

    function computeCameraGoal(snapNow) {
      var bounds = Engine.windowBoundsX(layout, win);
      var aspect = Math.max(0.36, width / Math.max(1, height));
      var fov = cameraMode === "overhead" ? 34 : (cameraMode === "side" ? 35 : 36);
      camFovGoal = fov;

      var vRad = (fov * Math.PI) / 180;
      var hTan = Math.tan(vRad / 2) * aspect;
      var halfSpan = bounds.span * 0.54;
      var dist = halfSpan / Math.max(0.16, hTan);

      if (cameraMode === "overhead") {
        var ovY = clamp(dist * 0.94, 9.0, 132);
        var ovZ = clamp(dist * 0.18 + 1.8, 3.6, 28);
        var ovTargetZ = -3.2 - Math.max(0, 1.0 - aspect) * 5.5;
        camPosGoal.set(bounds.center, ovY, ovZ);
        camTargetGoal.set(bounds.center, 0.35, ovTargetZ);
      } else if (cameraMode === "side") {
        var radius = clamp(dist * 0.88 + 3.2, 9.4, 96);
        var elev = clamp(0.46 + freePitch, 0.24, 1.12);
        var horiz = Math.cos(elev) * radius;
        var sdX = bounds.center + Math.sin(freeYaw) * horiz;
        var sdY = Math.max(3.6, Math.sin(elev) * radius);
        var sdZ = Math.cos(freeYaw) * horiz;
        camPosGoal.set(sdX, sdY, sdZ);
        camTargetGoal.set(bounds.center, 0.75, -2.6 - Math.max(0, 1.0 - aspect) * 5.0);
      } else {
        // Player POV (Close-up default): anchor 3D keys cleanly along the bottom frame in both landscape & tall portrait
        var portraitFactor = Math.max(0, 1.1 - aspect);
        var plY = clamp(dist * (0.48 + portraitFactor * 0.06), 5.8, 76);
        var plZ = clamp(dist * 0.84 + 3.6, 9.6, 108);
        var plTargetZ = -3.6 - portraitFactor * 7.5;
        camPosGoal.set(bounds.center, plY, plZ);
        camTargetGoal.set(bounds.center, 0.75, plTargetZ);
      }

      if (!cameraInitialized || snapNow) {
        camPosCur.copy(camPosGoal);
        camTargetCur.copy(camTargetGoal);
        camera.fov = camFovGoal;
        camera.position.copy(camPosCur);
        camera.lookAt(camTargetCur);
        camera.updateProjectionMatrix();
        cameraInitialized = true;
      }
    }

    function resize() {
      var rect = container.getBoundingClientRect();
      width = Math.max(120, Math.round(rect.width || 640));
      height = Math.max(120, Math.round(rect.height || 340));
      dpr = Math.min(2, root.devicePixelRatio || 1);
      renderer.setPixelRatio(dpr);
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      hudCanvas.width = Math.round(width * dpr);
      hudCanvas.height = Math.round(height * dpr);
      computeCameraGoal(true);
    }

    // Multi-touch pointer raycasting onto 3D keys (black keys prioritized over white keys)
    var raycaster = new THREE.Raycaster();
    var pointerNDC = new THREE.Vector2();
    var activePointers = new Map();
    var orbitPointerId = null;
    var orbitLastX = 0;
    var orbitLastY = 0;

    function raycastKey(clientX, clientY) {
      var rect = renderer.domElement.getBoundingClientRect();
      if (!rect.width || !rect.height) return null;
      pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNDC, camera);

      var hitsBlack = raycaster.intersectObjects(keyMeshesBlack, false);
      if (hitsBlack.length) return hitsBlack[0].object.userData.midi;
      var hitsWhite = raycaster.intersectObjects(keyMeshesWhite, false);
      if (hitsWhite.length) return hitsWhite[0].object.userData.midi;
      return null;
    }

    renderer.domElement.addEventListener("pointerdown", function (ev) {
      ev.preventDefault();
      try { renderer.domElement.setPointerCapture(ev.pointerId); } catch (e) {}
      var midi = raycastKey(ev.clientX, ev.clientY);
      if (midi !== null) {
        activePointers.set(ev.pointerId, midi);
        if (callbacks.onKeyDown) callbacks.onKeyDown(midi, 0.85, "touch");
      } else if (cameraMode === "side" && orbitPointerId === null) {
        orbitPointerId = ev.pointerId;
        orbitLastX = ev.clientX;
        orbitLastY = ev.clientY;
      }
    });

    renderer.domElement.addEventListener("pointermove", function (ev) {
      if (ev.pointerId === orbitPointerId) {
        ev.preventDefault();
        var dx = ev.clientX - orbitLastX;
        var dy = ev.clientY - orbitLastY;
        orbitLastX = ev.clientX;
        orbitLastY = ev.clientY;
        freeYaw = clamp(freeYaw - dx * 0.006, -0.95, 0.95);
        freePitch = clamp(freePitch + dy * 0.005, -0.22, 0.48);
        computeCameraGoal(false);
        return;
      }
      if (!activePointers.has(ev.pointerId)) return;
      ev.preventDefault();
      var prev = activePointers.get(ev.pointerId);
      var midi = raycastKey(ev.clientX, ev.clientY);
      if (midi !== prev) {
        if (prev !== null && callbacks.onKeyUp) callbacks.onKeyUp(prev, "touch");
        activePointers.set(ev.pointerId, midi);
        if (midi !== null && callbacks.onKeyDown) callbacks.onKeyDown(midi, 0.80, "touch");
      }
    });

    function releasePointer(ev) {
      if (ev.pointerId === orbitPointerId) {
        orbitPointerId = null;
      }
      if (!activePointers.has(ev.pointerId)) return;
      var prev = activePointers.get(ev.pointerId);
      activePointers.delete(ev.pointerId);
      if (prev !== null && callbacks.onKeyUp) callbacks.onKeyUp(prev, "touch");
    }
    renderer.domElement.addEventListener("pointerup", releasePointer);
    renderer.domElement.addEventListener("pointercancel", releasePointer);
    renderer.domElement.addEventListener("lostpointercapture", releasePointer);

    // Update falling note bar meshes & scrolling beat/bar gridlines
    function syncHighwayVisuals() {
      var unitsPerBeat = HIGHWAY_LEN / LOOKAHEAD_BEATS;

      // Grid lines
      var firstGrid = Math.floor(currentBeat);
      var maxGrid = Math.ceil(currentBeat + LOOKAHEAD_BEATS);
      var gIdx = 0;
      var b;
      for (b = firstGrid; b <= maxGrid && gIdx < GRID_POOL; b++) {
        var off = b - currentBeat;
        if (off < 0 || off > LOOKAHEAD_BEATS) continue;
        var gm = gridPool[gIdx++];
        var isBar = b % beatsPerBar === 0;
        gm.visible = true;
        gm.material = isBar ? barLineMat : beatLineMat;
        gm.scale.set(1, isBar ? 1.8 : 0.85, 1);
        gm.position.set(0, 0.02, -(off * unitsPerBeat));
      }
      while (gIdx < GRID_POOL) {
        gridPool[gIdx++].visible = false;
      }

      // Falling 3D note bars
      var nIdx = 0;
      var j;
      for (j = 0; j < visibleNotes.length && nIdx < NOTE_POOL; j++) {
        var note = visibleNotes[j];
        var kd = layout.byMidi[note.midi];
        if (!kd) continue;

        var startOff = Math.max(0, note.startOffset);
        var endOff = Math.min(LOOKAHEAD_BEATS, note.endOffset);
        if (endOff <= 0 || startOff >= LOOKAHEAD_BEATS) continue;

        var zFront = -(startOff * unitsPerBeat);
        var zBack = -(endOff * unitsPerBeat);
        var barLen = Math.max(0.18, (zFront - zBack) - 0.10);
        var zCenter = (zFront + zBack) / 2;
        var barW = kd.isBlack ? BLACK_W * 0.92 : WHITE_W * 0.82;
        var barH = kd.isBlack ? 0.30 : 0.24;

        var mesh = notePool[nIdx++];
        mesh.visible = true;
        mesh.position.set(kd.x, barH / 2 + 0.04, zCenter);
        mesh.scale.set(barW, barH, barLen);

        if (note.isWaiting) {
          mesh.material = waitNoteMat;
        } else if (note.hand === "L") {
          mesh.material = note.isActive ? lhActiveMat : lhNoteMat;
        } else {
          mesh.material = note.isActive ? rhActiveMat : rhNoteMat;
        }
      }
      while (nIdx < NOTE_POOL) {
        notePool[nIdx++].visible = false;
      }
    }

    // Draw crisp HiDPI projected key labels & bar labels on overlay 2D HUD canvas
    var projVec = new THREE.Vector3();
    function drawHudOverlay() {
      if (!hudCtx) return;
      var T = THEMES[theme] || THEMES.light;
      hudCtx.save();
      hudCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      hudCtx.clearRect(0, 0, width, height);

      var bounds = Engine.windowBoundsX(layout, win);
      var visibleWhiteSpan = Math.max(7, bounds.span);
      var pxPerWhite = width / visibleWhiteSpan;

      // Key labels (A-G or Movable Do-Si)
      if (labelMode !== "off") {
        var fontSizeWhite = clamp(Math.round(pxPerWhite * 0.29), 8, 12);
        var fontSizeBlack = clamp(Math.round(pxPerWhite * 0.19), 7, 9);
        var i;
        for (i = 0; i < layout.keys.length; i++) {
          var kd = layout.keys[i];
          if (kd.x < bounds.left - 0.5 || kd.x > bounds.right + 0.5) continue;
          // Keep satin black keys sleek when zoomed out wide (4oct/88), show crisp black-key labels at closer 2-3 oct zoom
          if (kd.isBlack && pxPerWhite < 44) continue;
          if (!kd.isBlack && pxPerWhite < 16 && kd.pc !== 0) continue;

          var ko = keyObjects[kd.midi];
          projVec.copy(ko.anchor);
          projVec.y -= ko.press * 0.22;
          projVec.project(camera);
          if (projVec.z > 1) continue;

          var sx = (projVec.x * 0.5 + 0.5) * width;
          var sy = (-projVec.y * 0.5 + 0.5) * height;
          if (sx < 6 || sx > width - 6 || sy < 6 || sy > height - 6) continue;

          var text = Engine.labelForKey(kd.midi, labelMode, tonic, preferFlats);
          if (!text) continue;

          var isPressed = ko.press > 0.12;
          var isWait = !!waitMidiSet[kd.midi];
          var isMiddleC = kd.midi === Engine.MIDDLE_C;

          hudCtx.textAlign = "center";
          hudCtx.textBaseline = "middle";
          if (isMiddleC && !isPressed && !isWait) {
            hudCtx.font = "700 " + fontSizeWhite + "px 'Encode Sans', sans-serif";
            hudCtx.fillStyle = T.labelMiddleC;
            hudCtx.fillText(text, sx, sy);
          } else {
            hudCtx.font = (kd.isBlack ? "600 " + fontSizeBlack : "600 " + fontSizeWhite) + "px 'Encode Sans', sans-serif";
            if (isPressed || isWait) {
              hudCtx.fillStyle = "#ffffff";
            } else {
              hudCtx.fillStyle = kd.isBlack ? T.labelBlack : T.labelWhite;
            }
            hudCtx.fillText(text, sx, sy);
          }
        }
      }

      // Draw Wait Mode target dot badge on waiting keys even if labels are off
      var wm;
      for (wm in waitMidiSet) {
        if (!Object.prototype.hasOwnProperty.call(waitMidiSet, wm)) continue;
        var wko = keyObjects[wm];
        if (!wko) continue;
        projVec.copy(wko.anchor);
        projVec.y += 0.12;
        projVec.project(camera);
        if (projVec.z > 1) continue;
        var wx = (projVec.x * 0.5 + 0.5) * width;
        var wy = (-projVec.y * 0.5 + 0.5) * height;
        var r = 5 + Math.sin(pulseClock * 7) * 1.6;
        hudCtx.beginPath();
        hudCtx.arc(wx, wy - 14, r, 0, Math.PI * 2);
        hudCtx.fillStyle = theme === "dark" ? "#34d399" : "#10b981";
        hudCtx.fill();
        hudCtx.strokeStyle = "#ffffff";
        hudCtx.lineWidth = 1.5;
        hudCtx.stroke();
      }

      // Subtle bar numbers pinned cleanly along the left rail below top HUD pills
      var unitsPerBeat = HIGHWAY_LEN / LOOKAHEAD_BEATS;
      var firstGrid = Math.floor(currentBeat);
      var maxGrid = Math.ceil(currentBeat + LOOKAHEAD_BEATS);
      var b;
      for (b = firstGrid; b <= maxGrid; b++) {
        if (b < 0 || b % beatsPerBar !== 0) continue;
        var off = b - currentBeat;
        if (off < 0.08 || off > LOOKAHEAD_BEATS - 0.25) continue;
        var localZ = -(off * unitsPerBeat);
        projVec.set(bounds.center, 0.06, localZ);
        highwayGroup.localToWorld(projVec);
        projVec.project(camera);
        if (projVec.z > 1) continue;
        var by = (-projVec.y * 0.5 + 0.5) * height;
        if (by > 46 && by < height - 108) {
          var bText = "Bar " + (Math.floor(b / beatsPerBar) + 1);
          hudCtx.font = "600 10px 'Encode Sans', sans-serif";
          var tw = hudCtx.measureText(bText).width;
          hudCtx.fillStyle = theme === "dark" ? "rgba(18, 20, 26, 0.72)" : "rgba(28, 31, 38, 0.68)";
          hudCtx.beginPath();
          if (typeof hudCtx.roundRect === "function") {
            hudCtx.roundRect(7, by - 16, tw + 10, 15, 4);
          } else {
            hudCtx.rect(7, by - 16, tw + 10, 15);
          }
          hudCtx.fill();
          hudCtx.textAlign = "left";
          hudCtx.textBaseline = "middle";
          hudCtx.fillStyle = "#f8fafc";
          hudCtx.fillText(bText, 12, by - 8.5);
        }
      }

      hudCtx.restore();
    }

    function render(dt) {
      var safeDt = clamp(dt || 0.016, 0.001, 0.06);
      pulseClock += safeDt;

      // Smooth damped camera transition
      var camAlpha = 1 - Math.exp(-safeDt * 8.5);
      camPosCur.lerp(camPosGoal, camAlpha);
      camTargetCur.lerp(camTargetGoal, camAlpha);
      if (Math.abs(camera.fov - camFovGoal) > 0.01) {
        camera.fov += (camFovGoal - camera.fov) * camAlpha;
        camera.updateProjectionMatrix();
      }
      camera.position.copy(camPosCur);
      camera.lookAt(camTargetCur);

      // Update physically damped key depressions & emissive highlights
      var T = THEMES[theme] || THEMES.light;
      var attackAlpha = 1 - Math.exp(-safeDt * 32);
      var releaseAlpha = 1 - Math.exp(-safeDt * 18);
      var waitPulse = 0.55 + 0.45 * Math.sin(pulseClock * 7);
      var m;
      for (m in keyObjects) {
        if (!Object.prototype.hasOwnProperty.call(keyObjects, m)) continue;
        var ko = keyObjects[m];
        var alpha = ko.targetPress > ko.press ? attackAlpha : releaseAlpha;
        ko.press += (ko.targetPress - ko.press) * alpha;
        if (ko.press < 0.002 && ko.targetPress === 0) ko.press = 0;

        // Hinge downward around back of key (+rotation.x depresses front of key along +Z)
        ko.pivot.rotation.x = ko.press * 0.068;

        var isWaiting = !!waitMidiSet[m];
        if (ko.press > 0.02) {
          var emHex = ko.role === "L" ? T.lhColor : T.rhColor;
          ko.mat.emissive.setHex(emHex);
          ko.mat.emissiveIntensity = 0.35 + ko.press * 0.55;
        } else if (isWaiting) {
          ko.mat.emissive.setHex(T.waitColor);
          ko.mat.emissiveIntensity = 0.35 + waitPulse * 0.45;
        } else if (ko.mat.emissiveIntensity > 0) {
          ko.mat.emissiveIntensity = 0;
        }
      }

      // Pulse waiting note material subtly
      waitNoteMat.emissiveIntensity = 0.65 + waitPulse * 0.5;

      syncHighwayVisuals();
      renderer.render(scene, camera);
      drawHudOverlay();
    }

    applyTheme(document.documentElement.classList.contains("dark") ? "dark" : "light");
    resize();

    return {
      mode: "webgl-3d",
      setTheme: applyTheme,
      setCameraMode: function (m) {
        cameraMode = m;
        computeCameraGoal();
      },
      setWindow: function (w) {
        win = w;
        computeCameraGoal();
      },
      setLabelMode: function (m) { labelMode = m; },
      setTonic: function (t, flats) { tonic = t; preferFlats = !!flats; },
      setQwertyOctave: function (oct) { qwertyOctave = oct; },
      setKeyVisual: function (midi, pressed, vel, role) {
        var ko = keyObjects[midi];
        if (!ko) return;
        ko.targetPress = pressed ? clamp(vel || 0.8, 0.42, 1.0) : 0;
        if (pressed) ko.role = role || "user";
      },
      setWaitKeys: function (midis) {
        waitMidiSet = {};
        var i;
        for (i = 0; i < midis.length; i++) waitMidiSet[midis[i]] = true;
      },
      setFallingNotes: function (notes, beat, bpb) {
        visibleNotes = notes || [];
        currentBeat = beat || 0;
        beatsPerBar = bpb || 4;
      },
      resize: resize,
      render: render,
      dispose: function () {
        if (envRT) envRT.dispose();
        renderer.dispose();
        if (renderer.domElement.parentNode) renderer.domElement.parentNode.removeChild(renderer.domElement);
        if (hudCanvas.parentNode) hudCanvas.parentNode.removeChild(hudCanvas);
      }
    };
  }

  // =========================================================================
  // Public Async Factory: loads vendored Three.js ESM with graceful 2.5D fallback
  // =========================================================================
  function create(container, callbacks) {
    var Engine = root.PianoStudioEngine;
    if (!Engine || !container) return Promise.resolve(null);
    var layout = Engine.buildKeyboardLayout();
    var cbs = callbacks || {};

    return import(THREE_URL)
      .then(function (THREE) {
        try {
          return createWebGL3D(THREE, container, Engine, layout, cbs);
        } catch (webglErr) {
          return createFallback25D(container, Engine, layout, cbs);
        }
      })
      .catch(function () {
        return createFallback25D(container, Engine, layout, cbs);
      });
  }

  root.Piano3DRenderer = {
    create: create
  };
})(typeof window !== "undefined" ? window : globalThis);
