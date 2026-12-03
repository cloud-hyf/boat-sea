/* 纵横四海 · 探索 3D 视图（PoC）
 * 只接管海面、岛屿、船只与地标，HUD / 靠岸 / 交易 / 海战仍走原有 DOM 与逻辑。
 * 通过 2D/3D 按钮切换；Three.js 未加载或初始化失败时自动留在 2D。
 */
'use strict';

(function () {
  const PITCHES = [60, 55, 42].map((d) => (d * Math.PI) / 180);
  const FOV = 45;

  const VIEW = {
    ready: false,
    failed: false,
    on: false,
    renderer: null,
    scene: null,
    camera: null,
    waterTex: null,
    shipGroup: null,
    hullGroup: null,
    shipId: null,
    shipLen: 200,
    ghost: false,
    aura: null,
    wake: [],
    wakeTex: null,
    wakeAcc: 0,
    lastT: 0,
    sails: [],
    oars: [],
    flags: [],
    wisps: [],
    markers: [],
    miniCtx: null,
    pitchCur: PITCHES[0],
    targetCur: null,
    lookCur: 0,
    panTarget: { x: 0, z: 0 },
    panCur: { x: 0, z: 0 },
    panShown: false,
    drag: null,
    pointers: new Map(),
    bound: false,
  };

  function available() {
    return typeof window.THREE !== 'undefined';
  }

  function makeWaterTexture() {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 512;
    const g = c.getContext('2d');
    const base = g.createLinearGradient(0, 0, 512, 512);
    base.addColorStop(0, '#16628c');
    base.addColorStop(1, '#0e4f75');
    g.fillStyle = base;
    g.fillRect(0, 0, 512, 512);

    for (let i = 0; i < 170; i += 1) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      const r = 20 + Math.random() * 70;
      const rg = g.createRadialGradient(x, y, 0, x, y, r);
      rg.addColorStop(0, i % 2 === 0 ? 'rgba(120,200,235,.1)' : 'rgba(8,45,70,.12)');
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = rg;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }

    g.strokeStyle = 'rgba(200,240,255,.22)';
    g.lineWidth = 2;
    for (let i = 0; i < 90; i += 1) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      const w = 20 + Math.random() * 60;
      g.beginPath();
      g.moveTo(x, y);
      g.quadraticCurveTo(x + w / 2, y + 6, x + w, y);
      g.stroke();
    }

    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.MirroredRepeatWrapping;
    tex.wrapT = THREE.MirroredRepeatWrapping;
    tex.repeat.set(56, 56);
    return tex;
  }

  function fallbackMarker(kind) {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = kind === 'port' ? '#e2b86b' : '#7fd6c4';
    g.strokeStyle = '#2c2114';
    g.lineWidth = 6;
    g.beginPath();
    g.moveTo(64, 12);
    g.lineTo(116, 64);
    g.lineTo(64, 116);
    g.lineTo(12, 64);
    g.closePath();
    g.fill();
    g.stroke();
    return c;
  }

  function labelTexture(text) {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 72;
    const g = c.getContext('2d');
    g.fillStyle = 'rgba(12,24,36,.86)';
    g.strokeStyle = 'rgba(226,184,107,.9)';
    g.lineWidth = 4;
    const r = 26;
    g.beginPath();
    g.moveTo(r, 6);
    g.lineTo(256 - r, 6);
    g.quadraticCurveTo(250, 6, 250, 6 + r);
    g.lineTo(250, 66 - r);
    g.quadraticCurveTo(250, 66, 256 - r, 66);
    g.lineTo(r, 66);
    g.quadraticCurveTo(6, 66, 6, 66 - r);
    g.lineTo(6, 6 + r);
    g.quadraticCurveTo(6, 6, r, 6);
    g.closePath();
    g.fill();
    g.stroke();
    g.fillStyle = '#f3e2b8';
    g.font = 'bold 34px "Songti SC","STSong","SimSun",serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, 128, 38);
    return new THREE.CanvasTexture(c);
  }

  function buildIslands(scene) {
    const sandMat = new THREE.MeshLambertMaterial({ color: 0xe6d2a0 });
    const rockMat = new THREE.MeshLambertMaterial({ color: 0x3a352a });
    const grassMat = new THREE.MeshLambertMaterial({ color: 0x6da354 });

    world.islands.forEach((s) => {
      const shape = new THREE.Shape();
      s.pts.forEach((p, i) => {
        const x = p.x - s.cx;
        const y = -(p.y - s.cy);
        if (i === 0) shape.moveTo(x, y);
        else shape.lineTo(x, y);
      });
      shape.closePath();

      const h = s.land ? 300 : Math.min(170, Math.max(40, s.r * 0.16));
      const geo = new THREE.ExtrudeGeometry(shape, {
        depth: h,
        bevelEnabled: false,
        curveSegments: 4,
      });
      geo.rotateX(-Math.PI / 2);
      const mesh = new THREE.Mesh(geo, [s.land ? grassMat : sandMat, rockMat]);
      mesh.position.set(s.cx, 0, s.cy);
      scene.add(mesh);

      // 内陆高地：大岛再叠一层台地，增强立体层次（大陆不叠，避免巨型台面）
      if (s.r > 700 && !s.land) {
        const hshape = new THREE.Shape();
        s.pts.forEach((p, i) => {
          const x = (p.x - s.cx) * 0.48;
          const y = -(p.y - s.cy) * 0.48;
          if (i === 0) hshape.moveTo(x, y);
          else hshape.lineTo(x, y);
        });
        hshape.closePath();
        const hgeo = new THREE.ExtrudeGeometry(hshape, {
          depth: h * 0.6,
          bevelEnabled: false,
          curveSegments: 4,
        });
        hgeo.rotateX(-Math.PI / 2);
        const hm = new THREE.Mesh(hgeo, [grassMat, rockMat]);
        hm.position.set(s.cx, h + 3, s.cy);
        scene.add(hm);
      }

      if (!s.land) {
        const gshape = new THREE.Shape();
        s.pts.forEach((p, i) => {
          const x = (p.x - s.cx) * 0.8;
          const y = -(p.y - s.cy) * 0.8;
          if (i === 0) gshape.moveTo(x, y);
          else gshape.lineTo(x, y);
        });
        gshape.closePath();
        const ggeo = new THREE.ShapeGeometry(gshape);
        ggeo.rotateX(-Math.PI / 2);
        const gm = new THREE.Mesh(ggeo, grassMat);
        gm.position.set(s.cx, h + 6, s.cy);
        scene.add(gm);
      }

      // 假投影，补足体块落地的重量感（大陆不画，避免错误的大椭圆阴影）
      if (!s.land) {
        const shadow = new THREE.Mesh(
          new THREE.CircleGeometry(1, 24),
          new THREE.MeshBasicMaterial({
            color: 0x041c2c,
            transparent: true,
            opacity: 0.3,
            depthWrite: false,
          })
        );
        shadow.rotation.x = -Math.PI / 2;
        shadow.scale.set(s.r * 1.05, s.r * 0.75, 1);
        shadow.position.set(s.cx + 20, 0.6, s.cy + h * 0.8);
        scene.add(shadow);
      }
    });
  }

  function buildMarkers(scene) {
    LOCATIONS.forEach((loc) => {
      const kind = loc.type === 'port' ? 'port' : 'dungeon';
      const src = kind === 'port' ? world.imgPort : world.imgDungeon;
      const tex = new THREE.CanvasTexture(src || fallbackMarker(kind));
      const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: true })
      );
      sprite.position.set(loc.anchor.x, 90, loc.anchor.y);
      sprite.scale.set(150, 150, 1);
      sprite.userData.kind = kind;
      sprite.userData.src = src || null;
      scene.add(sprite);
      VIEW.markers.push(sprite);

      const label = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: labelTexture(loc.name), transparent: true })
      );
      label.position.set(loc.anchor.x, 195, loc.anchor.y);
      label.scale.set(220, 62, 1);
      scene.add(label);
    });
  }

  // ---------------------------------------------------------------- 程序化低模船

  const SHIP_STYLE = {
    shachuan: { len: 190, wid: 72, hull: 0x9a6b3f, deck: 0xc99a5e, mast: 0x5a3d24, sail: 0xf2e6c8, flag: 0xd9b26a, masts: 2, deckY: 9, cabin: 1, oars: 0, guns: 0, trim: 0, glow: 0 },
    fuchuan: { len: 232, wid: 96, hull: 0x5e2f1d, deck: 0x8a552e, mast: 0x3f2a19, sail: 0xd9b98a, flag: 0xa83a30, masts: 3, deckY: 11, cabin: 1, oars: 0, guns: 10, trim: 0, glow: 0 },
    kuaixie: { len: 206, wid: 46, hull: 0xb07a3c, deck: 0xd3a25c, mast: 0x5a3d24, sail: 0xf7efd6, flag: 0xd9b26a, masts: 1, deckY: 7, cabin: 0, oars: 12, guns: 0, trim: 0, glow: 0 },
    louchuan: { len: 286, wid: 126, hull: 0x4a2a1a, deck: 0x7a4f2c, mast: 0x33200f, sail: 0xc7ab7e, flag: 0x8b3a32, masts: 4, deckY: 16, cabin: 2, oars: 0, guns: 0, trim: 1, glow: 0 },
    ghost: { len: 206, wid: 80, hull: 0x3d5f56, deck: 0x7fa79a, mast: 0x2a4038, sail: 0xbfe8d8, flag: 0x7fd6c4, masts: 2, deckY: 10, cabin: 1, oars: 0, guns: 0, trim: 0, glow: 1 },
  };

  function shipStyle() {
    return SHIP_STYLE[state.shipId] || SHIP_STYLE.shachuan;
  }

  function hullShape(st) {
    const w = st.wid / 2;
    const l = st.len / 2;
    const shape = new THREE.Shape();
    shape.moveTo(-w * 0.78, -l);
    shape.quadraticCurveTo(-w, -l * 0.35, -w * 0.86, l * 0.28);
    shape.quadraticCurveTo(-w * 0.5, l * 0.82, 0, l);
    shape.quadraticCurveTo(w * 0.5, l * 0.82, w * 0.86, l * 0.28);
    shape.quadraticCurveTo(w, -l * 0.35, w * 0.78, -l);
    shape.lineTo(w * 0.55, -l * 0.96);
    shape.lineTo(-w * 0.55, -l * 0.96);
    shape.closePath();
    return shape;
  }

  // 幽灵船冷光雾
  function mistTexture() {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const g = c.getContext('2d');
    const rg = g.createRadialGradient(64, 64, 8, 64, 64, 64);
    rg.addColorStop(0, 'rgba(150,245,220,.55)');
    rg.addColorStop(0.45, 'rgba(110,220,200,.28)');
    rg.addColorStop(1, 'rgba(110,220,200,0)');
    g.fillStyle = rg;
    g.fillRect(0, 0, 128, 128);
    return c;
  }

  // 帆布贴图：拼缝 + 色带 + 徽记
  function sailTexture(sailHex, bandHex, ghost) {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = `#${sailHex.toString(16).padStart(6, '0')}`;
    g.fillRect(0, 0, 128, 128);
    g.strokeStyle = 'rgba(90,70,40,.28)';
    g.lineWidth = 2;
    for (let x = 16; x < 128; x += 24) {
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, 128);
      g.stroke();
    }
    g.fillStyle = `#${bandHex.toString(16).padStart(6, '0')}`;
    g.globalAlpha = 0.85;
    g.fillRect(0, 94, 128, 16);
    g.globalAlpha = 1;
    g.strokeStyle = 'rgba(70,45,25,.5)';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(64, 40);
    g.lineTo(82, 64);
    g.lineTo(64, 88);
    g.lineTo(46, 64);
    g.closePath();
    g.stroke();
    if (ghost) {
      g.globalAlpha = 0.2;
      g.fillStyle = '#cffcf0';
      g.fillRect(0, 0, 128, 128);
    }
    return c;
  }

  function buildShipModel(scene) {
    const st = shipStyle();
    const ghost = st.glow > 0;
    const deckY = st.deckY;
    VIEW.sails = [];
    VIEW.oars = [];
    VIEW.flags = [];
    VIEW.wisps = [];
    const group = new THREE.Group();
    const inner = new THREE.Group();
    group.add(inner);

    const hullMat = new THREE.MeshLambertMaterial({
      color: st.hull,
      transparent: ghost,
      opacity: ghost ? 0.84 : 1,
    });
    const deckMat = new THREE.MeshLambertMaterial({
      color: st.deck,
      transparent: ghost,
      opacity: ghost ? 0.8 : 1,
    });
    const woodMat = new THREE.MeshLambertMaterial({ color: st.mast });
    const sailMat = new THREE.MeshLambertMaterial({
      map: new THREE.CanvasTexture(sailTexture(st.sail, st.flag, ghost)),
      side: THREE.DoubleSide,
      transparent: true,
      opacity: ghost ? 0.5 : 0.97,
    });
    const flagMat = new THREE.MeshLambertMaterial({
      color: st.flag,
      side: THREE.DoubleSide,
      transparent: ghost,
      opacity: ghost ? 0.7 : 1,
    });

    // 船体：俯视轮廓挤出，底面沉入水下
    const hh = deckY + 32;
    const hullGeo = new THREE.ExtrudeGeometry(hullShape(st), {
      depth: hh,
      bevelEnabled: false,
      curveSegments: 8,
    });
    hullGeo.rotateX(-Math.PI / 2);
    const hull = new THREE.Mesh(hullGeo, hullMat);
    hull.position.y = -hh + deckY;
    inner.add(hull);

    // 甲板
    const deckGeo = new THREE.ShapeGeometry(hullShape(st), 8);
    deckGeo.rotateX(-Math.PI / 2);
    const deck = new THREE.Mesh(deckGeo, deckMat);
    deck.scale.set(0.9, 1, 0.9);
    deck.position.y = deckY + 0.4;
    inner.add(deck);

    // 舷缘描边，让轮廓更清晰
    const rimPts = hullShape(st)
      .getPoints(26)
      .map((p) => new THREE.Vector3(p.x * 0.9, deckY + 1.2, -p.y * 0.9));
    const rim = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(rimPts),
      new THREE.LineBasicMaterial({ color: 0x2a1a10 })
    );
    inner.add(rim);

    // 甲板杂物与艉楼
    if (st.cabin === 0) {
      for (let i = 0; i < 2; i += 1) {
        const box = new THREE.Mesh(new THREE.BoxGeometry(14, 12, 16), woodMat);
        box.position.set(0, deckY + 6, st.len * (0.05 + i * 0.14));
        inner.add(box);
      }
    } else {
      const box = new THREE.Mesh(new THREE.BoxGeometry(12, 10, 14), woodMat);
      box.position.set(0, deckY + 5, -st.len * 0.02);
      inner.add(box);
    }
    if (st.guns > 0) {
      const poop = new THREE.Mesh(
        new THREE.BoxGeometry(st.wid * 0.52, 8, st.len * 0.15),
        deckMat
      );
      poop.position.set(0, deckY + 4, st.len * 0.36);
      inner.add(poop);
    }
    // 船首灯
    if (st.glow || st.cabin === 2) {
      const lamp = new THREE.Mesh(
        new THREE.SphereGeometry(3.4, 8, 6),
        new THREE.MeshBasicMaterial({ color: st.glow ? 0x9ff0dc : 0xffcf7a })
      );
      lamp.position.set(0, deckY + 9, -st.len * 0.46);
      inner.add(lamp);
    }

    // 船楼：楼船为双层船楼
    if (st.cabin > 0) {
      const cabW = st.wid * 0.46;
      const cabL = st.len * 0.2;
      const cabH = st.cabin === 2 ? 24 : 15;
      const cab = new THREE.Mesh(new THREE.BoxGeometry(cabW, cabH, cabL), woodMat);
      cab.position.set(0, deckY + cabH / 2, st.len * 0.2);
      inner.add(cab);
      const roof = new THREE.Mesh(
        new THREE.BoxGeometry(cabW * 1.08, 4, cabL * 1.08),
        deckMat
      );
      roof.position.set(0, deckY + cabH + 2, st.len * 0.2);
      inner.add(roof);

      if (st.cabin === 2) {
        const upper = new THREE.Mesh(
          new THREE.BoxGeometry(st.wid * 0.3, 18, st.len * 0.13),
          woodMat
        );
        upper.position.set(0, deckY + cabH + 11, st.len * 0.21);
        inner.add(upper);
        const roof2 = new THREE.Mesh(
          new THREE.BoxGeometry(st.wid * 0.34, 4, st.len * 0.15),
          deckMat
        );
        roof2.position.set(0, deckY + cabH + 22, st.len * 0.21);
        inner.add(roof2);
      }
    }

    // 炮口：福船两舷炮列
    if (st.guns > 0) {
      const gunMat = new THREE.MeshLambertMaterial({ color: 0x1d1d1d });
      const perSide = st.guns / 2;
      for (let i = 0; i < perSide; i += 1) {
        const z = -st.len * 0.24 + ((i + 0.5) * st.len * 0.42) / perSide;
        [-1, 1].forEach((side) => {
          const gun = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.4, 12, 6), gunMat);
          gun.rotation.z = Math.PI / 2;
          gun.position.set(side * st.wid * 0.46, deckY + 3, z);
          inner.add(gun);
        });
      }
    }

    // 船桨：快蟹船两舷划桨
    if (st.oars > 0) {
      const perSide = st.oars / 2;
      for (let i = 0; i < perSide; i += 1) {
        const z = -st.len * 0.28 + ((i + 0.5) * st.len * 0.5) / perSide;
        [-1, 1].forEach((side) => {
          const oar = new THREE.Mesh(
            new THREE.CylinderGeometry(1.1, 1.1, st.len * 0.3, 4),
            woodMat
          );
          oar.rotation.z = side * 1.0;
          oar.position.set(side * st.wid * 0.5, deckY - 3, z);
          inner.add(oar);
          VIEW.oars.push({ mesh: oar, side, phase: i * 0.7 + (side > 0 ? 0 : Math.PI) });
        });
      }
    }

    // 舷栏：楼船甲板围栏
    if (st.trim) {
      [-1, 1].forEach((side) => {
        const rail = new THREE.Mesh(
          new THREE.BoxGeometry(3, 5, st.len * 0.62),
          woodMat
        );
        rail.position.set(side * st.wid * 0.4, deckY + 3, 0);
        inner.add(rail);
      });
    }

    // 桅杆、横桁与帆
    const mastH = st.len * (st.masts === 1 ? 0.62 : 0.5);
    const patterns = {
      1: [0],
      2: [-0.12, 0.2],
      3: [-0.2, 0.04, 0.26],
      4: [-0.26, -0.06, 0.14, 0.32],
    };
    const zs = (patterns[st.masts] || patterns[2]).map((k) => k * st.len);

    zs.forEach((z, i) => {
      const mast = new THREE.Mesh(
        new THREE.CylinderGeometry(2.4, 3.0, mastH, 6),
        woodMat
      );
      mast.position.set(0, deckY + mastH / 2, z);
      inner.add(mast);

      const yard = new THREE.Mesh(
        new THREE.CylinderGeometry(1.4, 1.4, st.wid * 0.9, 5),
        woodMat
      );
      yard.rotation.z = Math.PI / 2;
      yard.position.set(0, deckY + mastH * 0.66, z);
      inner.add(yard);

      const sw = st.wid * 0.76;
      const sh = mastH * 0.5;
      const sailGeo = new THREE.PlaneGeometry(sw, sh, 6, 1);
      const pos = sailGeo.attributes.position;
      for (let k = 0; k < pos.count; k += 1) {
        const px = pos.getX(k);
        pos.setZ(k, Math.cos((px / sw) * Math.PI) * (i === 0 ? 9 : 7));
        // 幽灵船的帆边撕成不规则形状
        if (ghost && pos.getY(k) < 0) {
          pos.setY(k, pos.getY(k) - (k % 3) * 5);
        }
      }
      pos.needsUpdate = true;
      sailGeo.computeVertexNormals();
      const sail = new THREE.Mesh(sailGeo, sailMat);
      sail.position.set(0, deckY + mastH * 0.4, z + 2);
      inner.add(sail);
      VIEW.sails.push({
        mesh: sail,
        base: Float32Array.from(sailGeo.attributes.position.array),
        phase: i * 1.3,
      });

      if (i === zs.length - 1) {
        const flag = new THREE.Mesh(
          new THREE.PlaneGeometry(st.wid * 0.32, 13),
          flagMat
        );
        flag.position.set(0, deckY + mastH + 8, z);
        inner.add(flag);
        VIEW.flags.push(flag);
      }
    });

    // 船首斜桅
    const spur = new THREE.Mesh(
      new THREE.CylinderGeometry(1.5, 2.1, st.len * 0.3, 5),
      woodMat
    );
    spur.rotation.x = -1.15;
    spur.position.set(0, deckY + 12, -st.len * 0.44);
    inner.add(spur);

    // 幽灵船冷光
    if (ghost) {
      const aura = new THREE.Mesh(
        new THREE.CircleGeometry(st.len * 0.85, 32),
        new THREE.MeshBasicMaterial({
          map: new THREE.CanvasTexture(mistTexture()),
          transparent: true,
          opacity: 0.85,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      aura.rotation.x = -Math.PI / 2;
      aura.position.y = 1.4;
      inner.add(aura);
      VIEW.aura = aura;

      // 环绕的幽灵雾气
      for (let i = 0; i < 3; i += 1) {
        const w = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: new THREE.CanvasTexture(mistTexture()),
            transparent: true,
            opacity: 0.42,
            depthWrite: false,
          })
        );
        w.scale.set(64, 64, 1);
        inner.add(w);
        VIEW.wisps.push({
          sprite: w,
          phase: (i * Math.PI * 2) / 3,
          r: st.len * 0.42,
        });
      }
    }

    group.position.set(state.pos ? state.pos.x : WORLD.size / 2, 0, state.pos ? state.pos.y : WORLD.size / 2);
    scene.add(group);
    VIEW.shipGroup = group;
    VIEW.hullGroup = inner;
    VIEW.shipId = state.shipId;
    VIEW.shipLen = st.len;
    VIEW.ghost = ghost;
  }

  function rebuildShip() {
    if (VIEW.shipGroup) {
      VIEW.scene.remove(VIEW.shipGroup);
      VIEW.shipGroup.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) {
          if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
          else o.material.dispose();
        }
      });
    }
    VIEW.aura = null;
    buildShipModel(VIEW.scene);
  }

  // 帆面起伏、划桨、旗帜与幽灵雾气
  function updateShipAnim(t) {
    for (const s of VIEW.sails) {
      const pos = s.mesh.geometry.attributes.position;
      const base = s.base;
      for (let i = 0; i < pos.count; i += 1) {
        const x = base[i * 3];
        pos.setZ(i, base[i * 3 + 2] + Math.sin(t * 2.2 + x * 0.06 + s.phase) * 3);
      }
      pos.needsUpdate = true;
    }
    for (const o of VIEW.oars) {
      o.mesh.rotation.z = o.side * 1.0 + Math.sin(t * 2.6 + o.phase) * 0.16;
    }
    for (const f of VIEW.flags) {
      f.rotation.y = Math.sin(t * 2.1 + f.position.z * 0.08) * 0.22;
    }
    for (const w of VIEW.wisps) {
      const a = t * 0.6 + w.phase;
      w.sprite.position.set(
        Math.cos(a) * w.r,
        22 + Math.sin(t + w.phase) * 6,
        Math.sin(a) * w.r * 1.6
      );
    }
  }

  // ---------------------------------------------------------------- 浪花 / 尾流

  function foamTexture() {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const g = c.getContext('2d');
    const rg = g.createRadialGradient(32, 32, 4, 32, 32, 31);
    rg.addColorStop(0, 'rgba(255,255,255,0)');
    rg.addColorStop(0.55, 'rgba(255,255,255,.16)');
    rg.addColorStop(0.82, 'rgba(255,255,255,.72)');
    rg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = rg;
    g.fillRect(0, 0, 64, 64);
    return c;
  }

  function initWake(scene) {
    VIEW.wakeTex = new THREE.CanvasTexture(foamTexture());
    VIEW.wake = [];
    for (let i = 0; i < 64; i += 1) {
      const mat = new THREE.MeshBasicMaterial({
        map: VIEW.wakeTex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.visible = false;
      scene.add(mesh);
      VIEW.wake.push({ mesh, life: 0, max: 1, size: 1, baseOpacity: 0.5 });
    }
  }

  function spawnWake(x, z, size, life, color) {
    let slot = VIEW.wake.find((w) => w.life <= 0);
    if (!slot) slot = VIEW.wake[0];
    slot.life = life;
    slot.max = life;
    slot.size = size;
    slot.baseOpacity = 0.32;
    slot.mesh.visible = true;
    slot.mesh.position.set(x, 1.6, z);
    slot.mesh.rotation.z = Math.random() * Math.PI * 2;
    slot.mesh.material.opacity = 0.32;
    slot.mesh.material.color.setHex(color);
    slot.mesh.scale.set(size, size, 1);
  }

  function updateWake(dt, p, st) {
    const throttle = explore.throttle || 0;
    VIEW.wakeAcc += dt * (0.6 + throttle * 7);
    if (throttle > 0.12 && VIEW.wakeAcc > 1) {
      VIEW.wakeAcc = 0;
      const h = explore.heading;
      const dirx = Math.cos(h);
      const diry = Math.sin(h);
      const color = VIEW.ghost ? 0x9ff0dc : 0xe8f8ff;
      const back = st.len * 0.42;
      const side = (Math.random() - 0.5) * st.wid * 0.55;
      spawnWake(
        p.x - dirx * back - diry * side,
        p.y - diry * back + dirx * side,
        st.len * 0.24,
        1.4,
        color
      );
      // 船首浪
      spawnWake(
        p.x + dirx * st.len * 0.4,
        p.y + diry * st.len * 0.4,
        st.len * 0.16,
        0.7,
        color
      );
    }

    for (const w of VIEW.wake) {
      if (w.life <= 0) continue;
      w.life -= dt;
      const k = Math.max(0, w.life / w.max);
      w.mesh.material.opacity = w.baseOpacity * k;
      const s = w.size * (1.3 + (1 - k) * 0.9);
      w.mesh.scale.set(s, s, 1);
      if (w.life <= 0) {
        w.mesh.visible = false;
      }
    }
  }

  function clampPan() {
    // 拖动不再限制 3000，改为把镜头目标点限制在世界范围内
    const p = state.pos || { x: WORLD.size / 2, y: WORLD.size / 2 };
    const margin = 400;
    const tx = Math.max(margin, Math.min(WORLD.size - margin, p.x + VIEW.panTarget.x));
    const tz = Math.max(margin, Math.min(WORLD.size - margin, p.y + VIEW.panTarget.z));
    VIEW.panTarget.x = tx - p.x;
    VIEW.panTarget.z = tz - p.y;
  }

  function syncPanButton() {
    const has = Math.hypot(VIEW.panTarget.x, VIEW.panTarget.z) > 40;
    if (has !== VIEW.panShown) {
      VIEW.panShown = has;
      if (typeof window.updateCamButtons === 'function') window.updateCamButtons();
    }
  }

  function recenter() {
    VIEW.panTarget.x = 0;
    VIEW.panTarget.z = 0;
    VIEW.panCur.x = 0;
    VIEW.panCur.z = 0;
    VIEW.panShown = false;
    if (typeof window.updateCamButtons === 'function') window.updateCamButtons();
  }

  function panTo(x, z) {
    const p = state.pos || { x: WORLD.size / 2, y: WORLD.size / 2 };
    VIEW.panTarget.x = x - p.x;
    VIEW.panTarget.z = z - p.y;
    clampPan();
    syncPanButton();
  }

  function hasPan() {
    return Math.hypot(VIEW.panTarget.x, VIEW.panTarget.z) > 40;
  }

  function bindCamera(canvas) {
    if (VIEW.bound) return;
    VIEW.bound = true;

    canvas.addEventListener('pointerdown', (e) => {
      VIEW.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (VIEW.pointers.size === 1) {
        const r = canvas.getBoundingClientRect();
        VIEW.drag = {
          id: e.pointerId,
          x: e.clientX,
          y: e.clientY,
          scale: r.width / 1080 || 1,
        };
      } else {
        VIEW.drag = null; // 双指手势留给缩放
      }
    });

    canvas.addEventListener('pointermove', (e) => {
      if (!VIEW.pointers.has(e.pointerId)) return;
      VIEW.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const drag = VIEW.drag;
      if (!drag || drag.id !== e.pointerId || VIEW.pointers.size !== 1) return;
      const k = 1 / (drag.scale * explore.zoom);
      VIEW.panTarget.x -= (e.clientX - drag.x) * k;
      VIEW.panTarget.z -= (e.clientY - drag.y) * k;
      drag.x = e.clientX;
      drag.y = e.clientY;
      clampPan();
      syncPanButton();
    });

    const stop = (e) => {
      VIEW.pointers.delete(e.pointerId);
      if (VIEW.drag && VIEW.drag.id === e.pointerId) VIEW.drag = null;
    };
    canvas.addEventListener('pointerup', stop);
    canvas.addEventListener('pointercancel', stop);
    canvas.addEventListener('pointerleave', stop);
  }

  function init() {
    if (VIEW.ready) return true;
    if (VIEW.failed) return false;
    if (!available()) {
      VIEW.failed = true;
      return false;
    }
    try {
      const canvas = document.getElementById('world3d');
      if (!canvas) throw new Error('缺少 3D 画布');
      bindCamera(canvas);

      const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
      renderer.setPixelRatio(1);
      renderer.setSize(1080, 1920, false);
      renderer.setClearColor(0x082c46, 1);

      const scene = new THREE.Scene();
      scene.background = new THREE.Color(0x082c46);
      scene.fog = new THREE.Fog(0x082c46, 4600, 9000);

      const camera = new THREE.PerspectiveCamera(FOV, 1080 / 1920, 10, 30000);

      scene.add(new THREE.HemisphereLight(0xcdeeff, 0x123a52, 1.0));
      const sun = new THREE.DirectionalLight(0xfff3d6, 1.15);
      sun.position.set(-1200, 2600, 900);
      scene.add(sun);

      VIEW.waterTex = makeWaterTexture();
      const oceanSize = WORLD.size * 2;
      const water = new THREE.Mesh(
        new THREE.PlaneGeometry(oceanSize, oceanSize),
        new THREE.MeshPhongMaterial({
          color: 0x2f8fc4,
          map: VIEW.waterTex,
          shininess: 0,
          specular: 0x000000,
        })
      );
      water.rotation.x = -Math.PI / 2;
      water.position.set(WORLD.size / 2, -2, WORLD.size / 2);
      scene.add(water);

      buildIslands(scene);
      buildMarkers(scene);
      buildShipModel(scene);
      initWake(scene);

      VIEW.renderer = renderer;
      VIEW.scene = scene;
      VIEW.camera = camera;
      VIEW.miniCtx = document.getElementById('mini3d').getContext('2d');
      VIEW.ready = true;
      return true;
    } catch (err) {
      VIEW.failed = true;
      return false;
    }
  }

  function refreshTextures() {
    for (let i = 0; i < VIEW.markers.length; i += 1) {
      const m = VIEW.markers[i];
      const src = m.userData.kind === 'port' ? world.imgPort : world.imgDungeon;
      if (src && m.userData.src !== src) {
        m.material.map = new THREE.CanvasTexture(src);
        m.material.needsUpdate = true;
        m.userData.src = src;
      }
    }
  }

  function update(t) {
    const p = state.pos || { x: WORLD.size / 2, y: WORLD.size / 2 };
    const d = 2320 / explore.zoom;

    // 俯仰角平滑过渡
    const targetPitch = PITCHES[0];
    VIEW.pitchCur += (targetPitch - VIEW.pitchCur) * 0.12;

    // 航向前瞻：速度越快，视线越靠前
    const lookTarget = 260 * (explore.throttle || 0);
    VIEW.lookCur += (lookTarget - VIEW.lookCur) * 0.07;
    const hx = Math.cos(explore.heading) * VIEW.lookCur;
    const hz = Math.sin(explore.heading) * VIEW.lookCur;

    // 拖拽平移的阻尼
    VIEW.panCur.x += (VIEW.panTarget.x - VIEW.panCur.x) * 0.16;
    VIEW.panCur.z += (VIEW.panTarget.z - VIEW.panCur.z) * 0.16;

    const tx = p.x + hx + VIEW.panCur.x;
    const tz = p.y + hz + VIEW.panCur.z;
    if (!VIEW.targetCur) VIEW.targetCur = { x: tx, z: tz };
    VIEW.targetCur.x += (tx - VIEW.targetCur.x) * 0.18;
    VIEW.targetCur.z += (tz - VIEW.targetCur.z) * 0.18;

    // 相机避让陆地：找最远的可用机位，并做阻尼，避免贴岸时来回跳
    const camOffZ = d * Math.cos(VIEW.pitchCur);
    const camY = d * Math.sin(VIEW.pitchCur);
    let allowed = camOffZ;
    if (typeof landAt === 'function') {
      allowed = 0;
      const steps = 16;
      for (let i = steps; i >= 1; i -= 1) {
        const f = i / steps;
        if (!landAt(VIEW.targetCur.x, VIEW.targetCur.z + camOffZ * f)) {
          allowed = camOffZ * f;
          break;
        }
      }
    }
    if (VIEW.camDist == null) VIEW.camDist = camOffZ;
    VIEW.camDist += (allowed - VIEW.camDist) * 0.08;
    const camX = VIEW.targetCur.x;
    const camZ = VIEW.targetCur.z + VIEW.camDist;

    VIEW.camera.position.set(camX, camY, camZ);
    VIEW.camera.lookAt(VIEW.targetCur.x, 0, VIEW.targetCur.z);

    if (VIEW.waterTex) {
      VIEW.waterTex.offset.x = (t * 0.004) % 1;
      VIEW.waterTex.offset.y = (t * 0.0025) % 1;
    }

    if (VIEW.shipGroup) {
      if (VIEW.shipId !== state.shipId) rebuildShip();
      VIEW.shipGroup.position.set(p.x, 0, p.y);
      VIEW.shipGroup.rotation.y = -explore.heading - Math.PI / 2;
      if (VIEW.hullGroup) {
        VIEW.hullGroup.position.y = Math.sin(t * 1.8) * 2;
        VIEW.hullGroup.rotation.z = Math.sin(t * 1.6) * 0.025;
        VIEW.hullGroup.rotation.x = Math.sin(t * 1.1 + 1) * 0.012;
      }
      if (VIEW.aura) {
        const s = 1 + Math.sin(t * 1.4) * 0.08;
        VIEW.aura.scale.set(s, s, 1);
      }
      updateShipAnim(t);
    }

    const dt = VIEW.lastT ? Math.min(0.06, t - VIEW.lastT) : 0.016;
    VIEW.lastT = t;
    updateWake(dt, p, shipStyle());

    refreshTextures();
  }

  function render(t) {
    if (!VIEW.on || !VIEW.ready) return;
    update(t);
    VIEW.renderer.render(VIEW.scene, VIEW.camera);
    if (VIEW.miniCtx) {
      VIEW.miniCtx.clearRect(0, 0, 280, 280);
      drawMinimap(VIEW.miniCtx, 0, 0, 280);
    }
  }

  function set(on) {
    const canvas2d = document.getElementById('world-canvas');
    const canvas3d = document.getElementById('world3d');
    const mini = document.getElementById('mini3d');

    if (!on) {
      VIEW.on = false;
      recenter();
      VIEW.targetCur = null;
      if (canvas3d) canvas3d.classList.remove('on');
      if (canvas2d) canvas2d.classList.remove('off');
      if (mini) mini.classList.remove('on');
      return true;
    }

    if (!init()) {
      if (canvas3d) canvas3d.classList.remove('on');
      if (canvas2d) canvas2d.classList.remove('off');
      if (mini) mini.classList.remove('on');
      return false;
    }

    if (canvas2d) canvas2d.classList.add('off');
    if (canvas3d) canvas3d.classList.add('on');
    if (mini) mini.classList.add('on');
    VIEW.on = true;
    VIEW.targetCur = null;
    VIEW.pitchCur = PITCHES[0];
    // 在港口换过船的话，重新进入海图时立刻重建模型
    if (VIEW.ready && VIEW.shipGroup && VIEW.shipId !== state.shipId) rebuildShip();
    return true;
  }

  window.Explore3D = {
    available,
    init,
    set,
    render,
    recenter,
    panTo,
    hasPan,
    isOn: () => VIEW.on,
    ready: () => VIEW.ready,
  };
})();
