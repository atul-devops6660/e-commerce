/* Tiny WebGL renderer for the OUTFIT-122 fitting mannequin. One camera, one light rig. */
(function () {
  const SEG = 48, TAU = Math.PI * 2;

  // Loft elliptical rings [x, y, z, rx, rz] into a surface. gap(y) leaves the front open.
  function loft(rings, gap) {
    const v = [], idx = [];
    // smooth the profile with Catmull-Rom
    const r = [];
    for (let i = 0; i < rings.length - 1; i++) {
      const a = rings[Math.max(i - 1, 0)], b = rings[i], c = rings[i + 1], d = rings[Math.min(i + 2, rings.length - 1)];
      for (let s = 0; s < 6; s++) {
        const t = s / 6;
        r.push(b.map((_, k) => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t * t * t)));
      }
    }
    r.push(rings[rings.length - 1]);
    r.forEach(([x, y, z, rx, rz]) => {
      const g = gap ? gap(y) : 0;
      for (let j = 0; j <= SEG; j++) {
        const th = g + (TAU - 2 * g) * j / SEG; // th = 0 faces front (+z)
        v.push(x + Math.sin(th) * rx, y, z + Math.cos(th) * rz);
      }
    });
    for (let i = 0; i < r.length - 1; i++)
      for (let j = 0; j < SEG; j++) {
        const a = i * (SEG + 1) + j, b = a + SEG + 1;
        idx.push(a, a + 1, b, a + 1, b + 1, b);
      }
    // smooth normals
    const n = new Array(v.length).fill(0);
    for (let t = 0; t < idx.length; t += 3) {
      const [p, q, s] = [idx[t] * 3, idx[t + 1] * 3, idx[t + 2] * 3];
      const u = [0, 1, 2].map(k => v[q + k] - v[p + k]), w = [0, 1, 2].map(k => v[s + k] - v[p + k]);
      const f = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      for (const o of [p, q, s]) for (let k = 0; k < 3; k++) n[o + k] += f[k];
    }
    if (!gap) for (let i = 0; i < r.length; i++) { // weld the seam
      const a = i * (SEG + 1) * 3, b = a + SEG * 3;
      for (let k = 0; k < 3; k++) n[a + k] = n[b + k] = n[a + k] + n[b + k];
    }
    // orient outwards (rings may be listed top-down or bottom-up)
    const flip = rings[rings.length - 1][1] > rings[0][1] ? 1 : -1;
    return { v, n: n.map(x => x * flip), idx };
  }

  const ellipsoid = (x, y, z, rx, ry, rz) => loft(
    Array.from({ length: 13 }, (_, i) => {
      const a = -Math.PI / 2 + Math.PI * i / 12, c = Math.max(Math.cos(a), 0.02);
      return [x, y + Math.sin(a) * ry, z, c * rx, c * rz];
    }));

  // Body profile, bottom to top: [y, halfWidth, halfDepth]
  const TORSO = [[.875, .07, .082], [.91, .145, .1], [.95, .159, .104], [.98, .158, .104], [1.08, .142, .095], [1.2, .158, .108], [1.32, .182, .118], [1.42, .198, .106], [1.48, .178, .088], [1.52, .095, .07], [1.54, .052, .052]];
  const LEG = [[.95, .075, .08, .092], [.9, .08, .081, .095], [.84, .084, .078, .08], [.72, .088, .064, .068], [.52, .092, .05, .053], [.42, .093, .054, .057], [.28, .095, .046, .05], [.09, .097, .034, .036]]; // y, x, rx, rz
  const ARM = [[1.485, .165, .02], [1.45, .2, .052], [1.34, .232, .048], [1.18, .254, .039], [1.12, .262, .037], [1.0, .278, .033], [.88, .292, .026]]; // y, x, r

  function at(table, y) { // interpolate a profile row at height y
    const s = [...table].sort((a, b) => a[0] - b[0]);
    if (y <= s[0][0]) return [y, ...s[0].slice(1)];
    for (let i = 1; i < s.length; i++) if (y <= s[i][0]) {
      const t = (y - s[i - 1][0]) / (s[i][0] - s[i - 1][0]);
      return s[i].map((v, k) => k ? s[i - 1][k] + (v - s[i - 1][k]) * t : y);
    }
    return [y, ...s[s.length - 1].slice(1)];
  }
  const span = (table, lo, hi) => [lo, ...table.map(r => r[0]).filter(y => y > lo + .015 && y < hi - .015).sort((a, b) => a - b), hi].map(y => at(table, y));

  const torso = (lo, hi, off, gap) => loft(span(TORSO, lo, hi).map(([y, w, d]) => [0, y, 0, w + off, d + off]), gap);
  const legs = (lo, off) => [-1, 1].map(s => loft(span(LEG, lo, .95).map(([y, x, rx, rz]) => [s * x, y, 0, rx + off, rz + off])));
  const arms = (lo, off) => [-1, 1].map(s => loft(span(ARM, lo, 1.485).map(([y, x, r]) => [s * x, y, 0, r + off, r + off])));

  const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);

  // look = {top, bottom, layer, shoes} product objects; body = {skin, hair}
  function build(look, body) {
    const out = [], add = (meshes, color, pattern) => [].concat(meshes).forEach(m => out.push({ ...m, color: hex(color), pattern: pattern === 'stripe' ? 1 : 0 }));
    const skin = body.skin, base = '#d8d2cc';
    add([torso(.875, 1.54, 0), ...legs(.09, 0)], base);
    add(arms(.88, 0), skin);
    add(loft([[0, 1.5, 0, .056, .056], [0, 1.56, 0, .047, .048], [0, 1.63, .004, .05, .052]]), skin);
    add(ellipsoid(0, 1.695, .006, .084, .112, .096), skin);
    add(ellipsoid(0, 1.74, -.012, .092, .08, .102), body.hair);
    for (const s of [-1, 1]) {
      add(ellipsoid(s * .297, .835, .004, .024, .058, .033), skin);
      add(ellipsoid(s * .086, 1.69, .004, .012, .026, .018), skin);
      add(ellipsoid(s * .098, .045, .035, .052, .045, .112), look.shoes ? look.shoes.color : skin);
      add(loft([[s * .097, .05, 0, .04, .043], [s * .097, .11, 0, .035, .037]]), look.shoes ? look.shoes.color : skin);
    }
    const b = look.bottom;
    if (b) {
      const lo = b.style === 'shorts' ? .52 : .085;
      add([torso(.875, 1.04, .008), ...legs(lo, .011)], b.color);
      add(torso(1.015, 1.045, .0105), '#2a1a16');
    }
    const t = look.top;
    if (t) {
      const sleeve = { tee: 1.27, polo: 1.24 }[t.style] || .9;
      if (t.style === 'kurta') {
        add(loft([[0, .58, 0, .19, .13], [0, .75, 0, .184, .128], [0, .91, 0, .182, .126], [0, 1.0, 0, .174, .12]]), t.color);
        add(torso(.99, 1.535, .016), t.color);
      } else add(torso(.965, 1.535, .016), t.color, t.pattern);
      add(arms(sleeve, .011), t.color, t.pattern);
      add(loft([[0, 1.525, 0, .062, .061], [0, t.style === 'tee' ? 1.54 : 1.575, 0, .054, .055]]), t.color);
      if (t.style !== 'tee') for (let i = 0; i < (t.style === 'shirt' ? 6 : 3); i++) {
        const y = 1.46 - i * .075, d = at(TORSO, y)[2] + .018;
        add(ellipsoid(0, y, d, .007, .007, .004), '#b8a27a');
      }
    }
    const l = look.layer;
    if (l) {
      const blazer = l.style === 'blazer';
      const gap = blazer ? y => y > 1.18 ? Math.min(.04 + (y - 1.18) * 2.2, .72) : .04 + Math.max(1.05 - y, 0) * 1.4 : () => .17;
      add(torso(blazer ? .875 : .99, 1.525, .031, gap), l.color);
      add(arms(.92, .021), l.color);
      if (blazer) add(ellipsoid(0, 1.155, at(TORSO, 1.155)[2] + .033, .011, .011, .006), '#c9ad6e');
      else add(torso(.975, 1.015, .035), '#232328');
    }
    return out;
  }

  const VS = `attribute vec3 p,n; uniform mat4 mvp; uniform mat3 rot; uniform vec3 s; varying vec3 vn, op;
  void main(){ op=p; vn=rot*normalize(n/s); gl_Position=mvp*vec4(p,1.); }`;
  const FS = `precision mediump float; uniform vec3 c; uniform float pat, alpha; varying vec3 vn, op;
  void main(){
    if(alpha<1.){ float d=length(vec2(op.x,op.z)); gl_FragColor=vec4(.25,.04,.08,1.)*alpha*smoothstep(1.,0.,d/.42); return; }
    vec3 n=normalize(vn); if(!gl_FrontFacing) n=-n;
    vec3 col=c; if(pat>.5 && fract(op.x*38.)>.72) col=mix(c,vec3(.96),.7);
    float key=max(dot(n,normalize(vec3(-.5,.6,.65))),0.), fill=max(dot(n,normalize(vec3(.8,.1,.5))),0.);
    float rim=pow(1.-abs(n.z),3.);
    vec3 o=col*(.4+.62*key+.2*fill)+vec3(.9,.72,.76)*rim*.16;
    if(!gl_FrontFacing) o*=.55;
    gl_FragColor=vec4(o,1.);
  }`;

  function Stage(canvas) {
    const gl = canvas.getContext('webgl', { antialias: true, preserveDrawingBuffer: true });
    if (!gl) return null;
    const prog = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]]) {
      const sh = gl.createShader(type); gl.shaderSource(sh, src); gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
      gl.attachShader(prog, sh);
    }
    gl.linkProgram(prog); gl.useProgram(prog);
    const loc = { p: gl.getAttribLocation(prog, 'p'), n: gl.getAttribLocation(prog, 'n') };
    ['mvp', 'rot', 's', 'c', 'pat', 'alpha'].forEach(u => loc[u] = gl.getUniformLocation(prog, u));
    const upload = m => {
      const buf = (target, data) => { const b = gl.createBuffer(); gl.bindBuffer(target, b); gl.bufferData(target, data, gl.STATIC_DRAW); return b; };
      return { ...m, count: m.idx.length, pb: buf(gl.ARRAY_BUFFER, new Float32Array(m.v)), nb: buf(gl.ARRAY_BUFFER, new Float32Array(m.n)), ib: buf(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(m.idx)) };
    };
    let meshes = [];
    const shadow = upload({ v: [-.5, 0, -.5, .5, 0, -.5, .5, 0, .5, -.5, 0, .5], n: [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], idx: [0, 1, 2, 0, 2, 3] });

    this.set = (look, body) => {
      meshes.forEach(m => [m.pb, m.nb, m.ib].forEach(b => gl.deleteBuffer(b)));
      meshes = build(look, body).map(upload);
    };
    // view = {yaw, width, height scale, target y, visible world height}
    this.draw = (view) => {
      const { yaw = -.38, sx = 1, sy = 1, ty = .92, span: vis = 2.08 } = view;
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      const aspect = canvas.width / canvas.height, dist = 5;
      const f = 2 * dist / Math.max(vis, .95 / aspect);
      const co = Math.cos(yaw), si = Math.sin(yaw), near = 1, far = 12;
      const A = (far + near) / (near - far), B = 2 * far * near / (near - far);
      // projection * view(eye at y=ty, z=dist) * rotateY * scale, column major
      const mvp = [
        f / aspect * co * sx, 0, A * -si * sx, si * sx,
        0, f * sy, 0, 0,
        f / aspect * si * sx, 0, A * co * sx, -co * sx,
        0, -f * ty, B - A * dist, dist];
      gl.uniformMatrix4fv(loc.mvp, false, mvp);
      gl.uniformMatrix3fv(loc.rot, false, [co, 0, -si, 0, 1, 0, si, 0, co]);
      const one = (m, color, pat, alpha, s) => {
        gl.bindBuffer(gl.ARRAY_BUFFER, m.pb); gl.enableVertexAttribArray(loc.p); gl.vertexAttribPointer(loc.p, 3, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, m.nb); gl.enableVertexAttribArray(loc.n); gl.vertexAttribPointer(loc.n, 3, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m.ib);
        gl.uniform3fv(loc.c, color); gl.uniform1f(loc.pat, pat); gl.uniform1f(loc.alpha, alpha); gl.uniform3fv(loc.s, s);
        gl.drawElements(gl.TRIANGLES, m.count, gl.UNSIGNED_SHORT, 0);
      };
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.disable(gl.DEPTH_TEST);
      one(shadow, [0, 0, 0], 0, .3, [1, 1, 1]);
      gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST);
      meshes.forEach(m => one(m, m.color, m.pattern, 1, [sx, sy, sx]));
    };
  }
  window.Stage = Stage;
})();
