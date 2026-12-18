// v6, stable light, mobile food. The caller owns all linear memory.
// Coordinates, energy, and controller values stay f64. The browser and
// Node supply the same transcendentals as the reference JS implementation.
#![cfg_attr(target_arch = "wasm32", no_std)]
#[cfg(not(target_arch = "wasm32"))]
mod native;
include!("shared.rs");
#[repr(C)]
#[derive(Clone, Copy)]
struct Particle {
    p: Point,
    rich: f64, // 0 plankton, 1 carrion, 2 rooted algae
    expires: f64,
    left: f64,
}
impl Particle {
    fn amount(&self) -> f64 {
        if self.left < 0. {
            1.
        } else {
            self.left
        }
    }
}
#[repr(C)]
struct Tile {
    stock: f64,
    recharge: f64,
    len: u32,
    first: u32,
    light: f64,
    clarity: f64,
    clearance: f64,
    flow: Point,
    rocks: u32,
    edges: u32,
    end: u32,
    coast: u32,
    zone: u32,
    near: [u32; 25],
    items: [Particle; 5],
    algae: f64,
    detritus: f64,
}
#[repr(C)]
struct Body {
    id: f64,
    radius: f64,
    turn: f64,
    basal: f64,
    leaf: f64,
    cutting: f64,
    birth: f64,
    life: f64,
    drag: f64,
    angular: f64,
    mouth: f64,
    side_drag: f64,
    motor: f64,
    cross: f64,
    arm: f64,
    gut: f64,
    cells: [Point; MAX],
    axes: [Point; MAX],
    eff: [f64; MAX],
    guard: [u32; MAX],
    n: u32,
    role: u32,
    eyes: u32,
    kinds: [u8; MAX],
    degree: [u8; MAX],
    brain: [i8; 200],
    senses: [i8; 50],
    fins: u32,
    leaves: u32,
    mouths: u32,
}
#[repr(C)]
struct Budget {
    basal: f64,
    attack: f64,
    healing: f64,
    movement: f64,
    rotation: f64,
    forward: f64,
    lateral: f64,
    omega: f64,
    total: f64,
    solar: f64,
}
#[repr(C)]
struct Animal {
    pose: Pose,
    v: Point,
    energy: f64,
    age: f64,
    cool: f64,
    flash: f64,
    kills: f64,
    side: f64,
    window: f64,
    held: f64,
    graze: f64,
    budget: Budget,
    repair: [u32; MAX],
    home: u32,
    next: u32,
    safe: Point,
    old: Point,
    angle: f64,
    minerals: f64,
}
#[repr(C)]
struct Mind {
    signals: [f64; 20],
    out: [f64; 5],
    touch: f64,
    last: f64,
    local: [f64; 5],
}
#[repr(C)]
struct Route {
    p: Point,
    v: Point,
    bend: f64,
    phase: f64,
}
#[repr(C)]
pub struct Map {
    nx: usize,
    ny: usize,
    count: usize,
    rng: u32,
    dead: usize,
    parents: usize,
    tick: f64,
    sun: f64,
    food: f64,
    prey: f64,
    flow: f64,
    max_radius: f64,
    w: f64,
    h: f64,
    kills: f64,
    shed: f64,
    grazed: f64,
    carcasses: f64,
    harvested: f64,
    scavenged: f64,
    recycled: f64,
    strikes: f64,
    blocked: f64,
    tiles: *mut Tile,
    rocks: *const Rock,
    animals: *mut Animal,
    bodies: *const Body,
    eyes: *const Eye,
    minds: *mut Mind,
    order: *mut u32,
    events: *mut u32,
    routes: *const Route,
    schools: usize,
    colors: [[f64; 3]; 9],
    cycle: f64,
    high_power: f64,
}
#[no_mangle]
pub fn stride(i: usize) -> usize {
    [
        size_of::<Map>(),
        size_of::<Tile>(),
        size_of::<Rock>(),
        size_of::<Animal>(),
        size_of::<Body>(),
        size_of::<Eye>(),
        size_of::<Mind>(),
        size_of::<Route>(),
    ][i]
}
fn local_inputs(w: &Map, b: &Animal, g: &Body, v: &mut [f64; 5]) {
    let (mut x, mut y) = (0., 0.);
    let tile = w.tile(b.home);
    let scale = 0.25 / sq(1. + tile.len as f64);
    // The fixed offset order is identical on both sides of each seam.
    const OFFSETS: [(i8, i8); 24] = [
        (-1, -1),
        (0, -1),
        (1, -1),
        (-1, 0),
        (1, 0),
        (-1, 1),
        (0, 1),
        (1, 1),
        (-2, -2),
        (-1, -2),
        (0, -2),
        (1, -2),
        (2, -2),
        (-2, -1),
        (2, -1),
        (-2, 0),
        (2, 0),
        (-2, 1),
        (2, 1),
        (-2, 2),
        (-1, 2),
        (0, 2),
        (1, 2),
        (2, 2),
    ];
    for (&id, (dx, dy)) in tile.near[1..].iter().zip(OFFSETS) {
        let t = w.tile(id);
        if t.len == 0 {
            continue;
        }
        let dx = dx as f64;
        let dy = dy as f64;
        let mut s = 0.;
        for o in &t.items[..t.len as usize] {
            s += (if o.rich == 1. { 1.4 } else { 1. }) * o.amount();
        }
        let weight = scale * s / (1. + dx * dx + dy * dy);
        x += dx * weight;
        y += dy * weight;
    }
    v[0] = (b.pose.co * x + b.pose.si * y).clamp(-1., 1.);
    v[1] = (b.pose.co * y - b.pose.si * x).clamp(-1., 1.);
    v[2] = 0.;
    v[3] = b.side;
    v[4] = b.repair[..g.n as usize].iter().filter(|&&r| r != 0).count() as f64 / g.n as f64;
}
// One bit per tile after the route records. A full, empty tile is
// unchanged by a sweep. Every external write wakes it up again.
impl Map {
    fn active(&self) -> *mut u8 {
        unsafe { self.routes.add(self.schools) as *mut u8 }
    }
    fn wake(&self, i: u32) {
        unsafe {
            *self.active().add(i as usize / 8) |= 1 << (i % 8);
        }
    }
}
// Sweep the same band, in the same order as the JS reference. Diffusion
// and spores also reach empty neighbours, so the old idle-tile mask is
// inappropriate for the closed cycle.
fn nutrient_sweep(w: &mut Map, i: usize) {
    let t = unsafe { &mut *w.tiles.add(i) };
    for k in (0..t.len as usize).rev() {
        let o = t.items[k];
        if o.expires <= w.tick {
            remove_item(&mut t.items, &mut t.len, k);
            t.detritus += o.amount();
            w.recycled += 1.;
        }
    }
    let decay = t.detritus * 0.038;
    t.detritus -= decay;
    t.stock += decay;
    let dir = if ((w.tick as u64 - 1) / 48) % 2 == 1 {
        7
    } else {
        5
    };
    let q = unsafe { &mut *w.tiles.add(t.near[dir] as usize) };
    let flux = (t.stock - q.stock) * 0.055;
    t.stock -= flux;
    q.stock += flux;
    if t.zone != 3 && t.zone != 0 {
        return;
    }
    if t.zone == q.zone {
        let spores = (t.algae - q.algae) * 0.012;
        t.algae -= spores;
        q.algae += spores;
    }
    let light = (t.light * w.sun / 100.).clamp(0., 1.);
    let old = t.algae;
    let growth = t.stock.min(0.16 * light * old * (1. - old / 1.6));
    let dead = old * (0.009 + 0.035 * (1. - light));
    t.stock -= growth;
    t.algae += growth - dead;
    t.detritus += dead;
    if w.high_power != 0. && (i as u32).wrapping_mul(0x9e3779b1) >= 0x80000000 {
        return;
    }
    if t.algae < 1.12 || t.len >= 3 || t.items[..t.len as usize].iter().any(|o| o.rich == 2.) {
        return;
    }
    let p = Point {
        x: ((i % w.nx) as f64 + w.random()) * TILE,
        y: ((i / w.nx) as f64 + w.random()) * TILE,
    };
    if w.solid(p, 4.) {
        return;
    }
    let t = unsafe { &mut *w.tiles.add(i) };
    t.algae -= 1.;
    t.push(Particle {
        p,
        rich: 2.,
        expires: w.tick + 48. * 48.,
        left: -1.,
    });
}
fn plankton(w: &mut Map) {
    let band = w.nx * w.ny / 48;
    let phase = ((w.tick as u64 - 1) % 48) as usize;
    if w.cycle != 0. {
        for i in phase * band..(phase + 1) * band {
            nutrient_sweep(w, i);
        }
    } else {
        for byte in phase * (band / 8)..(phase + 1) * (band / 8) {
            let flags = unsafe { &mut *w.active().add(byte) };
            let mut mask = *flags;
            *flags = 0;
            while mask != 0 {
                let bit = mask.trailing_zeros();
                mask &= mask - 1;
                let i = 8 * byte + bit as usize;
                let t = unsafe { &mut *w.tiles.add(i) };
                if t.len == 0 && t.stock == 1. {
                    continue;
                }
                for k in (0..t.len as usize).rev() {
                    let o = t.items[k];
                    if o.expires <= w.tick {
                        remove_item(&mut t.items, &mut t.len, k);
                        t.stock = (t.stock + (if o.rich == 1. { 0.51 } else { 0.07 }) * o.amount())
                            .min(1.);
                        w.recycled += 1.;
                    }
                }
                t.stock = (t.stock + 0.0032 * 48. * t.recharge).min(1.);
                if t.len > 0 || t.stock < 1. {
                    *flags |= 1 << bit;
                }
            }
        }
    }
    if w.food == 0. {
        return;
    }
    for j in (phase..w.schools).step_by(48) {
        let r = unsafe { &*w.routes.add(j) };
        let a = r.phase + r.bend * w.tick;
        let x = wrap(
            (r.p.x + r.v.x * w.tick + 163. * unsafe { sin(a) }) % w.w,
            w.w,
        );
        let y = wrap(
            (r.p.y + r.v.y * w.tick + 143. * unsafe { cos(a * 1.31) }) % w.h,
            w.h,
        );
        let density = if w.high_power != 0. { 0.09 } else { 0.18 };
        let count = (w.food * density + w.random()) as usize;
        for _ in 0..count {
            let angle = w.random() * core::f64::consts::TAU;
            let d = 92. * unsafe { sqrt(w.random()) };
            let p = w.plus(
                Point { x, y },
                Point {
                    x: d * unsafe { cos(angle) },
                    y: d * unsafe { sin(angle) },
                },
            );
            let id = w.at(p);
            let unit = if w.cycle != 0. { 1. } else { 0.07 };
            if w.tile(id).stock < unit || w.tile(id).len >= 4 || w.solid(p, 4.) {
                continue;
            }
            if w.cycle != 0. && w.random() >= (w.tile(id).light * w.sun / 100. * 2.7).min(1.) {
                continue;
            }
            let t = unsafe { &mut *w.tiles.add(id as usize) };
            w.wake(id);
            t.stock -= unit;
            t.push(Particle {
                p,
                rich: 0.,
                expires: w.tick + 480.,
                left: -1.,
            });
        }
    }
}
fn physiology(b: &mut Animal, g: &Body, m: &Mind, decision: bool, high_power: bool) {
    b.age += 1.;
    b.cool = (b.cool - 1.).max(0.);
    b.flash = (b.flash - 1.).max(0.);
    let v = &mut b.budget;
    // Until the next command the exact same stroke applies unless an injury
    // disables or restores a fin. Recompute on the last tick of healing too.
    let wounded = b.repair[..g.n as usize].iter().any(|&r| r != 0);
    if decision || wounded || v.healing > 0. {
        let thrust = (m.out[1] - m.out[2].max(0.)).max(0.);
        let steer = m.out[0];
        let bend = steer * 0.42;
        let (co, si) = unsafe { (cos(bend), sin(bend)) };
        let (mut x, mut y, mut moment, mut working) = (0., 0., 0., 0.);
        let mut mask = g.fins;
        while mask != 0 {
            let i = mask.trailing_zeros() as usize;
            mask &= mask - 1;
            if b.repair[i] != 0 {
                continue;
            }
            let c = g.cells[i];
            let a = g.axes[i];
            let push = -g.motor * g.eff[i] * thrust;
            let fx = push * (co * a.x + si * a.y);
            let fy = push * (co * a.y - si * a.x);
            x += fx;
            y += fy;
            moment += c.x * fy - c.y * fx;
            working += 1.;
        }
        let root = unsafe { sqrt(g.cross) };
        v.forward = x / root;
        v.lateral = y * root;
        v.omega = if working == 0. {
            0.
        } else {
            g.turn * (steer * 0.76 + moment / (g.arm * 3.6)).clamp(-1., 1.)
        };
        v.movement = g.drag * sq(v.forward)
            + g.side_drag * sq(v.lateral)
            + 0.009 * working * thrust * thrust;
        v.rotation = g.angular * sq(v.omega);
        if high_power {
            v.forward *= 2.;
            v.lateral *= 2.;
            v.movement *= 4.;
        }
        v.forward *= 1.32;
        v.lateral *= 1.32;
    }
    v.basal = g.basal * if b.repair[0] != 0 { 1.45 } else { 1. };
    v.healing = 0.;
    v.attack = 0.;
    b.graze = (b.graze - 1.).max(0.);
    b.window = (b.window - 1.).max(0.);
    if m.out[3] <= 0. {
        b.held = 0.;
    }
    if g.cutting > 0. && m.out[3] > 0. && b.cool == 0. && b.window == 0. {
        b.window = if b.held > 0. { 9. } else { 12. };
        b.held = 1.;
        b.cool = 20.;
        v.attack = 0.78 + 0.12 * g.cutting;
    }
    if b.window > 0. {
        v.attack += 0.064 * g.cutting;
    }
    if high_power {
        v.attack *= 4.;
    }
    if wounded && b.energy > g.birth * 0.12 {
        for r in &mut b.repair[..g.n as usize] {
            if *r != 0 {
                *r -= 1;
                v.healing += 0.17;
            }
        }
    }
    v.total = v.basal + v.movement + v.rotation + v.healing + v.attack;
}
#[inline]
fn can_eat(w: &Map, b: &Animal, g: &Body, o: &Particle) -> bool {
    let d = w.diff(o.p, b.pose.p);
    if dist(d) > sq(g.radius + 5.) {
        return false;
    }
    let mut mask = g.mouths;
    while mask != 0 {
        let i = mask.trailing_zeros() as usize;
        mask &= mask - 1;
        let v = b.pose.xy[i];
        if b.repair[i] == 0 && sq(d.x - v.x) + sq(d.y - v.y) < sq(R + 6.) {
            return true;
        }
    }
    false
}
fn eat(w: &mut Map, b: &mut Animal, g: &Body, id: u32) {
    let t = unsafe { &mut *w.tiles.add(id as usize) };
    for j in (0..t.len as usize).rev() {
        let o = t.items[j];
        if can_eat(w, b, g, &o) {
            let amount = o.amount();
            let rich = o.rich == 1.;
            let bite = amount.min(if rich { 1. / 14. } else { 0.1 });
            if w.cycle != 0. {
                let keep = (1. - b.minerals).min(bite * 0.57);
                b.minerals += keep;
                t.detritus += bite - keep;
                let gain = if o.rich == 2. {
                    68. * (1. - 0.82 * g.gut)
                } else if rich {
                    162. * (0.32 + 0.68 * g.gut)
                } else {
                    84. * (1. - 0.4 * g.gut)
                };
                b.energy += bite
                    * gain
                    * if !rich && g.cutting > 0. { 0.72 } else { 1. }
                    * if !rich && w.high_power != 0. { 2. } else { 1. };
            } else {
                b.energy += bite
                    * if rich {
                        162. * (0.46 + 0.54 * g.gut)
                    } else {
                        84. * (1. - 0.48 * g.gut) * if g.cutting > 0. { 0.72 } else { 1. }
                    };
            }
            t.items[j].left = amount - bite;
            if amount - bite > 1e-9 {
                continue;
            }
            if rich {
                w.scavenged += 1.;
            } else if o.rich == 2. {
                w.grazed += 1.;
            } else {
                w.harvested += 1.;
            }
            remove_item(&mut t.items, &mut t.len, j);
            b.flash = 4.;
        }
    }
}
// dispatch_apply_f is synchronous. Each task reads frozen animal poses,
// writes only its observer's Mind, next Animal and candidate bits, and
// never calls Node APIs. Randomness and contested food stay serial.
#[cfg(target_os = "macos")]
mod parallel {
    use super::*;
    use std::ffi::c_void;
    extern "C" {
        fn dispatch_get_global_queue(priority: isize, flags: usize) -> *mut c_void;
        fn dispatch_apply_f(
            n: usize,
            queue: *mut c_void,
            context: *mut c_void,
            work: unsafe extern "C" fn(*mut c_void, usize),
        );
    }
    struct Batch<'a> {
        world: &'a Map,
        ids: &'a [u32],
        threads: usize,
        first: bool,
        dest: *mut Animal,
    }
    unsafe extern "C" fn chunk(ctx: *mut c_void, i: usize) {
        let job = &*ctx.cast::<Batch>();
        let at = |i| job.ids.len() * i / job.threads;
        for k in at(i)..at(i + 1) {
            let id = job.ids[k];
            let w = job.world;
            observe(w, id);
            let out = job.dest.add(id as usize);
            std::ptr::copy_nonoverlapping(w.animals.add(id as usize), out, 1);
            motion(w, id, job.first, &mut *out);
            // The unused tail of the death list has one slot per survivor.
            // All hints are consumed before finish appends any deaths.
            let hits = candidates(w, id, &*out);
            *w.events.add(w.dead + k) = hits;
            if hits & 1 == 0 {
                (*out).energy -= (*out).budget.total;
            }
        }
    }
    pub(super) fn plan(w: &Map, ids: &[u32], threads: usize, first: bool, dest: *mut Animal) {
        let job = Batch {
            world: w,
            ids,
            dest,
            threads,
            first,
        };
        let ctx = std::ptr::from_ref(&job).cast_mut().cast();
        unsafe {
            let q = dispatch_get_global_queue(0, 0);
            dispatch_apply_f(threads, q, ctx, chunk);
        }
    }
}
fn observe(w: &Map, id: u32) {
    let m = unsafe { &mut *w.minds.add(id as usize) };
    if m.last == 0. || (w.tick + w.body(id).id) as u64 % 6 == 0 {
        sense(w, id, m);
    }
}
fn motion(w: &Map, id: u32, first: bool, b: &mut Animal) {
    let g = unsafe { &*w.bodies.add(id as usize) };
    let m = unsafe { &mut *w.minds.add(id as usize) };
    if m.last == w.tick {
        b.side = 0.;
    }
    physiology(b, g, m, first || m.last == w.tick, w.high_power != 0.);
    let v = &b.budget;
    let p = &mut b.pose;
    b.old = p.p;
    b.angle = p.angle;
    p.angle += v.omega;
    if p.angle != b.angle {
        p.rotate(g);
    }
    p.p.x = wrap(p.p.x + p.co * v.forward - p.si * v.lateral, w.w);
    p.p.y = wrap(p.p.y + p.si * v.forward + p.co * v.lateral, w.h);
    w.shore(p, g, m, b.old, b.angle);
    b.safe = p.p;
}
// During feeding tiles can only lose particles in the closed cycle.
// Earlier contact pairs can move a body, so only use occupancy hints
// when it still occupies the original tile.
#[cfg(target_os = "macos")]
fn candidates(w: &Map, id: u32, b: &Animal) -> u32 {
    let g = w.body(id);
    let mut food = w.cycle == 0.;
    let mut mask = 0;
    for (k, &tile) in w.tile(b.home).near[..9].iter().enumerate() {
        let t = w.tile(tile);
        if t.first != END && (t.first != id || b.next != END) {
            mask |= 1 << k;
        }
        if !food
            && t.items[..t.len as usize]
                .iter()
                .any(|o| can_eat(w, b, g, o))
        {
            food = true;
        }
    }
    (mask << 1) | food as u32
}
fn feed(w: &mut Map, id: u32) {
    let g = unsafe { &*w.bodies.add(id as usize) };
    let b = unsafe { &mut *w.animals.add(id as usize) };
    if g.leaf > 0. {
        let p = &b.pose;
        b.budget.solar = 0.;
        let mut mask = g.leaves;
        while mask != 0 {
            let i = mask.trailing_zeros() as usize;
            mask &= mask - 1;
            if b.repair[i] != 0 {
                continue;
            }
            let pt = w.plus(p.p, p.xy[i]);
            let tile = w.at(pt);
            w.wake(tile);
            let t = unsafe { &mut *w.tiles.add(tile as usize) };
            let gain = g.leaf
                * (1. - 0.07 * g.degree[i] as f64)
                * (1.8 * t.light * w.sun / 100.).min(1.)
                * (2. * t.stock).min(1.);
            b.budget.solar += gain;
            t.stock = (t.stock - gain * 0.003).max(0.);
            b.energy += gain;
            if gain > 0.
                && t.len < 4
                && b.energy > g.birth * 0.65
                && w.random() < gain * w.food / 100. / 410.
            {
                t.push(Particle {
                    p: pt,
                    rich: 0.,
                    expires: w.tick + 1750.,
                    left: -1.,
                });
                b.energy -= 84.;
                w.shed += 1.;
            }
        }
    }
    if g.mouth > 0. {
        eat(w, b, g, b.home);
        let r = g.radius + 6.;
        let p = b.pose.p;
        let x = p.x - ((p.x / TILE) as usize) as f64 * TILE;
        let y = p.y - ((p.y / TILE) as usize) as f64 * TILE;
        if r > TILE / 2. || x < r || x > TILE - r || y < r || y > TILE - r {
            let p = w.diff(
                p,
                Point {
                    x: ((b.home as usize % w.nx) as f64 + 0.5) * TILE,
                    y: ((b.home as usize / w.nx) as f64 + 0.5) * TILE,
                },
            );
            let edge = TILE / 2. - g.mouth;
            let mut near = [0; 9];
            near.copy_from_slice(&w.tile(b.home).near[..9]);
            if p.y <= -edge {
                if p.x <= -edge {
                    eat(w, b, g, near[1])
                }
                eat(w, b, g, near[2]);
                if p.x >= edge {
                    eat(w, b, g, near[3])
                }
            }
            if p.x <= -edge {
                eat(w, b, g, near[4])
            }
            if p.x >= edge {
                eat(w, b, g, near[5])
            }
            if p.y >= edge {
                if p.x <= -edge {
                    eat(w, b, g, near[6])
                }
                eat(w, b, g, near[7]);
                if p.x >= edge {
                    eat(w, b, g, near[8])
                }
            }
        }
    }
    b.energy -= b.budget.total;
}
fn shield(b: &Animal, g: &Body, i: usize, x: f64, y: f64) -> Option<usize> {
    if g.kinds[i] == 6 && b.repair[i] == 0 {
        return Some(i);
    }
    let mut mask = g.guard[i];
    while mask != 0 {
        let j = mask.trailing_zeros() as usize;
        mask &= mask - 1;
        if b.repair[j] == 0
            && (b.pose.xy[j].x - b.pose.xy[i].x) * x + (b.pose.xy[j].y - b.pose.xy[i].y) * y
                > -R * 0.4
        {
            return Some(j);
        }
    }
    None
}
#[derive(Default)]
struct Hit {
    i: usize,
    j: usize,
    x: f64,
    y: f64,
    teeth: u32,
    alignment: f64,
}
impl Hit {
    fn add(&mut self, a: &Animal, g: &Body, i: usize, j: usize, x: f64, y: f64) {
        if a.window == 0. || a.repair[i] != 0 || g.degree[i] == 6 {
            return;
        }
        let c = g.axes[i];
        let p = &a.pose;
        let alignment = (p.co * c.x - p.si * c.y) * x + (p.si * c.x + p.co * c.y) * y;
        if alignment < -0.2 {
            return;
        }
        if self.teeth == 0 || alignment > self.alignment {
            self.alignment = alignment;
            self.i = i;
            self.j = j;
            self.x = x;
            self.y = y;
        }
        self.teeth |= 1 << i;
    }
    fn strike(&self, w: &mut Map, a: &mut Animal, b: &mut Animal, g: &Body) {
        if self.teeth == 0
            || a.window == 0.
            || b.age < 72.
            || b.energy <= 0.
            || a.energy <= 0.
            || w.prey <= 0.
            || a.repair[self.i] != 0
        {
            return;
        }
        a.window = 0.;
        a.cool = 28.;
        a.flash = 5.;
        let cover = shield(b, g, self.j, -self.x, -self.y);
        let extra = (self.teeth.count_ones() - 1) as f64;
        let u = w.diff(a.pose.p, a.old);
        let v = w.diff(b.pose.p, b.old);
        let speed = (((u.x - v.x) * self.x + (u.y - v.y) * self.y) / 3.).clamp(-1., 1.);
        let shelter = if w.tile(w.at(w.plus(b.pose.p, b.pose.xy[self.j]))).zone == 3 {
            0.67
        } else {
            1.
        };
        let quality = (0.79 + 0.17 * self.alignment + 0.12 * speed + 0.09 * extra) * shelter;
        if w.random() >= quality * w.prey / 100. {
            return;
        }
        let loss = b.energy.min(
            (if w.high_power != 0. { 2. } else { 1. })
                * (if cover.is_some() { 0.23 } else { 1. })
                * (184. + 32. * speed + 27. * self.alignment + 33. * extra),
        );
        let wound = cover.unwrap_or(self.j);
        b.repair[wound] = if g.kinds[wound] == 6 { 56 } else { 96 };
        if w.cycle != 0. {
            let mass = (1. - a.minerals).min(b.minerals * 0.5 * (loss / b.energy));
            a.minerals += mass;
            b.minerals -= mass;
        }
        b.energy -= loss;
        a.energy += loss * 0.81;
        b.flash = 7.;
        w.strikes += 1.;
        if cover.is_some() {
            w.blocked += 1.;
        }
        if b.energy <= 0. {
            a.kills += 1.;
            w.kills += 1.;
            a.cool = 52.;
        }
    }
}
fn graze(
    w: &mut Map,
    a: &mut Animal,
    b: &mut Animal,
    ga: &Body,
    gb: &Body,
    i: usize,
    j: usize,
    x: f64,
    y: f64,
) {
    if a.graze != 0.
        || ga.role != 1
        || a.repair[i] != 0
        || b.repair[j] != 0
        || b.age < 72.
        || a.energy <= 0.
        || b.energy <= 0.
        || shield(b, gb, j, -x, -y).is_some()
    {
        return;
    }
    let loss = (b.energy * 0.22).min(61.);
    b.energy -= loss;
    a.energy += loss * (0.98 - 0.40 * ga.gut);
    b.repair[j] = 30;
    a.graze = 40.;
    a.flash = 4.;
    b.flash = 3.;
    w.grazed += 1.;
}
// Earlier pairs may move either body. Always read the current pose.
fn contact(w: &mut Map, i: u32, j: u32) {
    let a = unsafe { &mut *w.animals.add(i as usize) };
    let b = unsafe { &mut *w.animals.add(j as usize) };
    let ga = unsafe { &*w.bodies.add(i as usize) };
    let gb = unsafe { &*w.bodies.add(j as usize) };
    let d = w.diff(b.pose.p, a.pose.p);
    if dist(d) > sq(ga.radius + gb.radius) {
        return;
    }
    let left = d.x + b.pose.x0 - 2. * R - 1e-9;
    let right = d.x + b.pose.x1 + 2. * R + 1e-9;
    let top = d.y + b.pose.y0 - 2. * R - 1e-9;
    let bottom = d.y + b.pose.y1 + 2. * R + 1e-9;
    if a.pose.x1 < left || a.pose.x0 > right || a.pose.y1 < top || a.pose.y0 > bottom {
        return;
    }
    let (mut ha, mut hb) = (Hit::default(), Hit::default());
    let (mut min, mut nx, mut ny) = (4. * R * R, 0., 0.);
    for k in 0..ga.n as usize {
        let q = a.pose.xy[k];
        if q.x < left || q.x > right || q.y < top || q.y > bottom {
            continue;
        }
        for l in 0..gb.n as usize {
            let x = d.x + b.pose.xy[l].x - q.x;
            let y = d.y + b.pose.xy[l].y - q.y;
            let s = x * x + y * y;
            if s > 4. * R * R {
                continue;
            }
            unsafe {
                (*w.minds.add(i as usize)).touch = 1.;
                (*w.minds.add(j as usize)).touch = 1.;
            }
            let (ux, uy) = if s == 0. {
                (1., y)
            } else {
                let u = unsafe { sqrt(s) };
                (x / u, y / u)
            };
            a.side = (a.pose.co * uy - a.pose.si * ux).clamp(-1., 1.);
            b.side = (b.pose.si * ux - b.pose.co * uy).clamp(-1., 1.);
            let ta = ga.kinds[k];
            let tb = gb.kinds[l];
            if ta == FANG {
                ha.add(a, ga, k, l, ux, uy);
            }
            if tb == FANG {
                hb.add(b, gb, l, k, -ux, -uy);
            }
            if ta == MOUTH && tb == 1 {
                graze(w, a, b, ga, gb, k, l, ux, uy);
            }
            if tb == MOUTH && ta == 1 {
                graze(w, b, a, gb, ga, l, k, -ux, -uy);
            }
            if s < min {
                min = s;
                nx = x;
                ny = y;
            }
        }
    }
    ha.strike(w, a, b, gb);
    hb.strike(w, b, a, ga);
    if min < 4. * R * R {
        let h = if min == 0. {
            0.001
        } else {
            unsafe { sqrt(min) }
        };
        let push = (R * 2. - h + 0.05) / h;
        let f = gb.n as f64 / (ga.n + gb.n) as f64;
        a.pose.p = w.plus(
            a.pose.p,
            Point {
                x: -nx * push * f,
                y: -ny * push * f,
            },
        );
        b.pose.p = w.plus(
            b.pose.p,
            Point {
                x: nx * push * (1. - f),
                y: ny * push * (1. - f),
            },
        );
    }
}
fn finish(w: &mut Map, id: u32, boundary: bool) -> bool {
    let g = unsafe { &*w.bodies.add(id as usize) };
    let b = unsafe { &mut *w.animals.add(id as usize) };
    let m = unsafe { &mut *w.minds.add(id as usize) };
    if b.pose.p.x != b.safe.x || b.pose.p.y != b.safe.y {
        w.shore(&mut b.pose, g, m, b.old, b.angle);
    }
    b.v = w.diff(b.pose.p, b.old);
    if w.cycle != 0. && w.tick as u64 % 48 == 0 {
        let waste = b.minerals * 0.042;
        b.minerals -= waste;
        unsafe {
            (*w.tiles.add(w.at(b.pose.p) as usize)).detritus += waste;
        }
    }
    if b.energy <= 0. || b.age > g.life {
        let p = b.pose.p;
        let i = w.at(p);
        let clear = w.tile(i).len < 5 && !w.solid(p, 4.);
        let t = unsafe { &mut *w.tiles.add(i as usize) };
        w.wake(i);
        if w.cycle != 0. {
            if clear && b.minerals > 0.02 {
                t.push(Particle {
                    p,
                    rich: 1.,
                    expires: w.tick + 920.,
                    left: b.minerals,
                });
                w.carcasses += 1.;
            } else {
                t.detritus += b.minerals;
            }
            return false;
        }
        t.stock = (t.stock + 0.05).min(1.);
        if clear {
            t.push(Particle {
                p,
                rich: 1.,
                expires: w.tick + 920.,
                left: if b.energy <= 0. { 0.45 } else { 0.8 },
            });
            w.carcasses += 1.;
        }
        return false;
    }
    // JS handles pairing and mutation in the original order every sixth tick.
    if !boundary {
        b.energy = b.energy.min(1.7 * g.birth);
    } else if b.age > 130. && b.energy >= 1.12 * g.birth && m.out[4] > 0. {
        w.parents += 1;
    }
    true
}
// Stop at a trace / breeding boundary or an earlier requested snapshot.
#[no_mangle]
pub fn run(w: &mut Map, steps: usize, first: bool) {
    step_batch(w, steps, first, 1, core::ptr::null_mut())
}
fn step_batch(w: &mut Map, steps: usize, first: bool, threads: usize, mut dest: *mut Animal) {
    w.dead = 0;
    w.parents = 0;
    for step in 0..steps {
        if w.count == 0 {
            return;
        }
        w.tick += 1.;
        plankton(w);
        w.max_radius = 0.;
        let ids = unsafe { core::slice::from_raw_parts_mut(w.order, w.count) };
        for &id in ids.iter().rev() {
            let b = unsafe { &mut *w.animals.add(id as usize) };
            b.home = w.at(b.pose.p);
            let t = unsafe { &mut *w.tiles.add(b.home as usize) };
            b.next = t.first;
            t.first = id;
            w.max_radius = w.max_radius.max(w.body(id).radius);
        }
        let first = first && step == 0;
        let parallel = cfg!(target_os = "macos") && threads > 1 && ids.len() >= 256;
        if parallel {
            #[cfg(target_os = "macos")]
            parallel::plan(w, ids, threads, first, dest);
            core::mem::swap(&mut dest, &mut w.animals);
            for (k, &id) in ids.iter().enumerate() {
                if unsafe { *w.events.add(w.dead + k) } & 1 != 0 {
                    feed(w, id);
                }
            }
        } else {
            for &id in ids.iter() {
                observe(w, id);
            }
            for &id in ids.iter() {
                motion(w, id, first, unsafe { &mut *w.animals.add(id as usize) });
                feed(w, id);
            }
        }
        for (index, &id) in ids.iter().enumerate() {
            let b = w.animal(id);
            let home = b.home;
            let next = b.next;
            let tile = w.at(b.pose.p);
            unsafe {
                (*w.tiles.add(home as usize)).first = next;
            }
            let mut active = if parallel && tile == home {
                unsafe { *w.events.add(w.dead + index) >> 1 }
            } else {
                511
            };
            while active != 0 {
                let k = active.trailing_zeros() as usize;
                active &= active - 1;
                let mut j = w.tile(w.tile(tile).near[k]).first;
                while j != END {
                    contact(w, id, j);
                    j = w.animal(j).next;
                }
            }
        }
        let boundary = w.tick as u64 % 6 == 0;
        let mut len = 0;
        for j in 0..ids.len() {
            let id = ids[j];
            if finish(w, id, boundary) {
                ids[len] = id;
                len += 1;
            } else {
                unsafe {
                    *w.events.add(w.dead) = id;
                }
                w.dead += 1;
            }
        }
        w.count = len;
        if boundary {
            return;
        }
    }
}
