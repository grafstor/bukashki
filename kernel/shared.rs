// Shared rigid geometry, optical filters, recurrent network and food order.
use core::mem::size_of;
#[cfg(target_arch = "wasm32")]
#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! {
    core::arch::wasm32::unreachable()
}

#[cfg(target_arch = "wasm32")]
#[link(wasm_import_module = "math")]
extern "C" {
    fn sin(x: f64) -> f64;
    fn cos(x: f64) -> f64;
    fn tanh(x: f64) -> f64;
    fn sqrt(x: f64) -> f64;
}
#[cfg(not(target_arch = "wasm32"))]
use native::{cos, sin, tanh};
#[cfg(not(target_arch = "wasm32"))]
#[inline(always)]
unsafe fn sqrt(x: f64) -> f64 {
    x.sqrt()
}
const R: f64 = 8.5;
const TILE: f64 = 96.;
const END: u32 = u32::MAX;
const MAX: usize = 24;
const FANG: u8 = 3;
const MOUTH: u8 = 2;
const FOOD: usize = 7;
const STONE: usize = 8;
const OWN: usize = 9;
const EMPTY: usize = 10;

#[repr(C)]
#[derive(Clone, Copy, Default)]
struct Point {
    x: f64,
    y: f64,
}
#[repr(C)]
struct Rock {
    p: Point,
    r: f64,
}
#[repr(C)]
struct Eye {
    range: f64,
    night: f64,
    dirs: [Point; 11],
    cell: u32,
    n: u32,
    filter: [i8; 42],
}
#[repr(C)]
#[derive(Clone, Copy)]
struct Pose {
    p: Point,
    angle: f64,
    co: f64,
    si: f64,
    x0: f64,
    x1: f64,
    y0: f64,
    y1: f64,
    xy: [Point; MAX],
}
impl Pose {
    fn rotate(&mut self, body: &Body) {
        let (c, s) = unsafe { (cos(self.angle), sin(self.angle)) };
        self.co = c;
        self.si = s;
        self.x0 = f64::INFINITY;
        self.y0 = f64::INFINITY;
        self.x1 = f64::NEG_INFINITY;
        self.y1 = f64::NEG_INFINITY;
        for (pt, v) in self.xy.iter_mut().zip(&body.cells[..body.n as usize]) {
            pt.x = v.x * c - v.y * s;
            pt.y = v.x * s + v.y * c;
            if pt.x < self.x0 {
                self.x0 = pt.x
            };
            if pt.x > self.x1 {
                self.x1 = pt.x
            };
            if pt.y < self.y0 {
                self.y0 = pt.y
            };
            if pt.y > self.y1 {
                self.y1 = pt.y
            };
        }
    }
}
#[inline]
fn wrap(x: f64, len: f64) -> f64 {
    if x < 0. {
        x + len
    } else if x >= len {
        x - len
    } else {
        x
    }
}
#[inline]
fn delta(x: f64, len: f64) -> f64 {
    if x > len * 0.5 {
        x - len
    } else if x < -len * 0.5 {
        x + len
    } else {
        x
    }
}
#[inline]
fn sq(x: f64) -> f64 {
    x * x
}
#[inline]
fn dist(p: Point) -> f64 {
    sq(p.x) + sq(p.y)
}
impl Map {
    #[inline]
    fn at(&self, p: Point) -> u32 {
        ((p.x / TILE) as usize + self.nx * ((p.y / TILE) as usize)) as u32
    }
    #[inline]
    fn plus(&self, p: Point, q: Point) -> Point {
        Point {
            x: wrap(p.x + q.x, self.w),
            y: wrap(p.y + q.y, self.h),
        }
    }
    #[inline]
    fn diff(&self, p: Point, q: Point) -> Point {
        Point {
            x: delta(p.x - q.x, self.w),
            y: delta(p.y - q.y, self.h),
        }
    }
    #[inline]
    fn tile(&self, i: u32) -> &Tile {
        unsafe { &*self.tiles.add(i as usize) }
    }
    #[inline]
    fn body(&self, i: u32) -> &Body {
        unsafe { &*self.bodies.add(i as usize) }
    }
    #[inline]
    fn animal(&self, i: u32) -> &Animal {
        unsafe { &*self.animals.add(i as usize) }
    }
    #[inline]
    fn rock(&self, i: u32) -> &Rock {
        unsafe { &*self.rocks.add(i as usize) }
    }
    #[inline]
    fn random(&mut self) -> f64 {
        let mut a = self.rng;
        a ^= a << 13;
        a ^= a >> 17;
        a ^= a << 5;
        self.rng = a;
        a as f64 / 4294967296.
    }
    fn solid(&self, p: Point, radius: f64) -> bool {
        let t = self.tile(self.at(Point {
            x: wrap(p.x, self.w),
            y: wrap(p.y, self.h),
        }));
        for id in t.rocks..t.edges {
            let rock = self.rock(id);
            if dist(self.diff(p, rock.p)) < sq(radius + rock.r) {
                return true;
            }
        }
        false
    }
    fn shore(&self, pose: &mut Pose, body: &Body, m: &mut Mind, old: Point, angle: f64) {
        if self.tile(self.at(pose.p)).clearance > body.radius {
            return;
        }
        #[cfg(shoals)]
        if body.radius < 2. * TILE - 70. {
            let t = self.tile(self.at(pose.p));
            if !(t.end..t.coast).any(|i| {
                let r = self.rock(i);
                let d = self.diff(r.p, pose.p);
                let reach = r.r + R + 0.001;
                d.x >= pose.x0 - reach
                    && d.x <= pose.x1 + reach
                    && d.y >= pose.y0 - reach
                    && d.y <= pose.y1 + reach
                    && dist(d) < sq(r.r + body.radius + 0.001)
            }) {
                return;
            }
        }
        for _ in 0..4 {
            let mut hit = false;
            for k in 0..body.n as usize {
                let c = pose.xy[k];
                let p = Point {
                    x: pose.p.x + c.x,
                    y: pose.p.y + c.y,
                };
                let t = self.tile(self.at(self.plus(pose.p, c)));
                for id in t.rocks..t.edges {
                    let rock = self.rock(id);
                    let d = self.diff(p, rock.p);
                    let d2 = dist(d);
                    if d2 >= sq(rock.r + R) {
                        continue;
                    }
                    hit = true;
                    m.touch = 1.;
                    let push = (rock.r + R + 0.001)
                        / (if d2 == 0. { 1. } else { unsafe { sqrt(d2) } })
                        - 1.;
                    pose.p = self.plus(
                        pose.p,
                        Point {
                            x: d.x * push,
                            y: d.y * push,
                        },
                    );
                    break;
                }
            }
            if !hit {
                return;
            }
        }
        for k in 0..body.n as usize {
            let p = pose.xy[k];
            if self.solid(
                Point {
                    x: pose.p.x + p.x,
                    y: pose.p.y + p.y,
                },
                R,
            ) {
                pose.p = old;
                pose.angle = angle;
                pose.rotate(body);
                return;
            }
        }
    }
}
fn remove_item(items: &mut [Particle; 5], len: &mut u32, j: usize) {
    for k in j + 1..*len as usize {
        items[k - 1] = items[k]
    }
    *len -= 1;
}
impl Tile {
    fn push(&mut self, item: Particle) {
        self.items[self.len as usize] = item;
        self.len += 1
    }
}
#[derive(Clone, Copy, Default)]
struct Ray {
    dir: Point,
    d: f64,
    kind: usize,
    speed: f64,
}
#[inline(always)]
fn hit(rays: &mut [Ray], p: Point, r: f64, kind: usize, v: Point) {
    let d2 = dist(p) - r * r;
    for ray in rays {
        let d = ray.dir;
        let along = p.x * d.x + p.y * d.y;
        if d2 >= 0. && (along <= 0. || along > ray.d + r) {
            continue;
        }
        let disc = along * along - d2;
        if disc < 0. {
            continue;
        }
        let t = if d2 < 0. {
            0.
        } else {
            along - unsafe { sqrt(disc) }
        };
        if t >= ray.d {
            continue;
        }
        ray.d = t;
        ray.kind = kind;
        ray.speed = ((v.x * d.x + v.y * d.y) / 6.).clamp(-1., 1.);
    }
}
#[inline]
fn periodic(i: i32, n: usize) -> usize {
    if i < 0 {
        (i + n as i32) as usize
    } else if i as usize >= n {
        i as usize - n
    } else {
        i as usize
    }
}
fn sense(w: &Map, id: u32, m: &mut Mind) {
    let b = w.animal(id);
    let body = w.body(id);
    let pose = &b.pose;
    let s = &mut m.signals;
    let light = |t: &Tile| (t.light * w.sun / 100.).clamp(0., 1.);
    s[0] = light(w.tile(b.home));
    s[1] = 0.;
    s[2] = 0.;
    s[3] = (b.energy / (1.7 * body.birth)).clamp(0., 1.);
    s[4] = m.touch;
    m.touch = 0.;
    s[5..14].fill(0.);
    let mut total = 0;
    for i in 0..body.eyes {
        let e = unsafe { &*w.eyes.add(id as usize * MAX + i as usize) };
        #[cfg(shoals)]
        if b.repair[e.cell as usize] > 0 {
            continue;
        }
        let origin = w.plus(pose.p, pose.xy[e.cell as usize]);
        let t = w.tile(w.at(origin));
        let range = e.range
            * t.clarity
            * (0.18 + 0.82 * (e.night + (1. - e.night) * unsafe { sqrt(light(t)) }));
        let mut buf = [Ray::default(); 11];
        let rays = &mut buf[..e.n as usize];
        for (r, a) in rays.iter_mut().zip(e.dirs.iter()) {
            r.dir = Point {
                x: pose.co * a.x - pose.si * a.y,
                y: pose.si * a.x + pose.co * a.y,
            };
            r.kind = EMPTY;
            r.d = range;
        }
        let pad = range + w.max_radius.max(70.);
        let left = rays[0].dir;
        let right = rays[e.n as usize - 1].dir;
        let outside = |p: Point, r: f64| {
            left.x * p.y - left.y * p.x < -r || right.x * p.y - right.y * p.x > r
        };
        let lo = |x: f64| {
            let v = (x - pad) / TILE;
            v as i32 - (v < (v as i32) as f64) as i32
        };
        let hi = |x: f64| ((x + pad) / TILE) as i32;
        for y in lo(origin.y)..=hi(origin.y) {
            let row = periodic(y, w.ny) * w.nx;
            for x in lo(origin.x)..=hi(origin.x) {
                let t = w.tile((row + periodic(x, w.nx)) as u32);
                for j in t.edges..t.end {
                    let r = w.rock(j);
                    let p = w.diff(r.p, origin);
                    if dist(p) < sq(range + r.r) && !outside(p, r.r + 0.001) {
                        hit(rays, p, r.r, STONE, b.v)
                    }
                }
                if t.len > 0 {
                    let c = Point {
                        x: (x as f64 + 0.5) * TILE - origin.x,
                        y: (y as f64 + 0.5) * TILE - origin.y,
                    };
                    #[cfg(shoals)]
                    let in_view = !outside(c, TILE * core::f64::consts::FRAC_1_SQRT_2 + 7.001)
                        && sq((c.x.abs() - 48.).max(0.)) + sq((c.y.abs() - 48.).max(0.))
                            < sq(range + 7.);
                    #[cfg(not(shoals))]
                    let in_view = !outside(c, 72.) && dist(c) < sq(range + 72.);
                    if in_view {
                        let v = Point {
                            x: b.v.x - t.flow.x * w.flow,
                            y: b.v.y - t.flow.y * w.flow,
                        };
                        for o in &t.items[..t.len as usize] {
                            let p = w.diff(o.p, origin);
                            #[cfg(shoals)]
                            if dist(p) < sq(range + 7.) {
                                hit(rays, p, 7., if o.rich == 2. { 1 } else { FOOD }, v);
                            }
                            #[cfg(not(shoals))]
                            if dist(p) < sq(range + 4.) && !outside(p, 4.001) {
                                hit(rays, p, 4., FOOD, v)
                            }
                        }
                    }
                }
                let mut j = t.first;
                while j != END {
                    let k = j;
                    let other = w.animal(k);
                    j = other.next;
                    let g = w.body(k);
                    let p = w.diff(other.pose.p, origin);
                    if dist(p) > sq(range + g.radius) || outside(p, g.radius + 0.001) {
                        continue;
                    }
                    let v = Point {
                        x: b.v.x - other.v.x,
                        y: b.v.y - other.v.y,
                    };
                    for h in 0..g.n as usize {
                        if k == id && h == e.cell as usize {
                            continue;
                        }
                        let a = other.pose.xy[h];
                        let c = Point {
                            x: p.x + a.x,
                            y: p.y + a.y,
                        };
                        if dist(c) < sq(range + R) && !outside(c, R + 0.001) {
                            hit(
                                rays,
                                c,
                                R,
                                if k == id { OWN } else { g.kinds[h] as usize },
                                v,
                            )
                        }
                    }
                }
            }
        }
        let strength = 1. / (e.n as f64 * unsafe { sqrt(body.eyes as f64) });
        for (r, a) in rays.iter().zip(&e.dirs) {
            if r.kind == OWN {
                continue;
            }
            let q = w.plus(
                Point {
                    x: pose.p.x + pose.xy[e.cell as usize].x,
                    y: pose.p.y + pose.xy[e.cell as usize].y,
                },
                Point {
                    x: r.dir.x * r.d,
                    y: r.dir.y * r.d,
                },
            );
            let dl = light(w.tile(w.at(q))) - s[0];
            s[1] += dl * a.x;
            s[2] += dl * a.y;
            total += 1;
            if r.kind == EMPTY {
                continue;
            }
            let rgb = w.colors[r.kind];
            let close = 1. - r.d / range;
            for k in 0..3 {
                let f = |i: usize| e.filter[k * 14 + i] as f64;
                let v = f(r.kind)
                    + 0.4 * (f(9) * rgb[0] + f(10) * rgb[1] + f(11) * rgb[2])
                    + f(12) * close
                    + f(13) * r.speed;
                let response = unsafe { tanh(v / 16.) } * strength * (0.5 + close) * 3.;
                s[5 + k * 3] += a.x * response;
                s[6 + k * 3] += a.y * response;
                s[7 + k * 3] += response;
            }
        }
    }
    s[1] /= total.max(1) as f64;
    s[2] /= total.max(1) as f64;
    for v in &mut s[5..14] {
        *v = v.clamp(-1., 1.)
    }
    #[cfg(shoals)]
    local_inputs(w, b, body, &mut m.local);
    let mut hidden = [0.; 5];
    for layer in 0..2 {
        let out = if layer == 0 { &mut hidden } else { &mut m.out };
        for (i, d) in out.iter_mut().enumerate() {
            let mut sum = 0.;
            let weights = &body.brain[(layer * 5 + i) * 20..];
            for j in 0..20 {
                sum += weights[j] as f64 * s[j]
            }
            #[cfg(shoals)]
            for j in 0..5 {
                sum += body.senses[(layer * 5 + i) * 5 + j] as f64 * m.local[j];
            }
            *d = unsafe { tanh(sum / 16.) };
        }
        if layer == 0 {
            s[15..].copy_from_slice(&hidden)
        }
    }
    m.last = w.tick;
}
