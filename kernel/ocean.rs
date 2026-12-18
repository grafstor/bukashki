// Fixed-step ocean kernel. The worker coordinator owns all allocations and
// schedules prepare -> plan (disjoint slots, shared old poses) -> commit.
// All records have C layout. bridge.js packs them once, then only on birth.
#![cfg_attr(target_arch = "wasm32", no_std)]
#[cfg(not(target_arch = "wasm32"))]
mod native;
include!("shared.rs");
#[repr(C)]
#[derive(Clone, Copy)]
struct Particle {
    p: Point,
    rich: f64,
}
#[repr(C)]
struct Transfer {
    item: Particle,
    dest: u32,
}
#[repr(C)]
struct Tile {
    base: f64,
    food: f64,
    clarity: f64,
    flow: Point,
    light: f64,
    stock: f64,
    clearance: f64,
    items: [Particle; 5],
    len: u32,
    first: u32,
    incoming: u32,
    rocks: u32,
    edges: u32,
    end: u32,
    near: [u32; 9],
    dirty: u32,
}
#[repr(C)]
struct Body {
    id: f64,
    radius: f64,
    speed: f64,
    turn: f64,
    cost: f64,
    leaf: f64,
    cutting: f64,
    birth: f64,
    life: f64,
    cells: [Point; MAX],
    n: u32,
    role: u32,
    eyes: u32,
    kinds: [u8; MAX],
    guard: [u8; MAX],
    brain: [i8; 200],
    drag: f64,
    angular: f64,
    mouth: f64,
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
    home: u32,
    next: u32,
    cost: f64,
    safe: Point,
    old: Point,
    angle: f64,
}
#[repr(C)]
struct Mind {
    signals: [f64; 20],
    out: [f64; 5],
    touch: f64,
    last: f64,
}
// Slots are stable until death. Order stores the live slots in birth order.
// JS allocates each pointee as a separate aligned region in wasm linear memory.
// plan() owns a slice of minds and next poses. After a barrier, predict()
// reads those poses and writes a disjoint slice of contact predictions.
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
    balanced: f64,
    seasons: f64,
    kills: f64,
    max_radius: f64,
    w: f64,
    h: f64,
    season: f64,
    tiles: *mut Tile,
    rocks: *const Rock,
    animals: *mut Animal,
    bodies: *const Body,
    eyes: *const Eye,
    minds: *mut Mind,
    plans: *mut Animal,
    order: *mut u32,
    events: *mut u32,
    transfers: *mut Transfer,
    colors: [[f64; 3]; 9],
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
        size_of::<Animal>(),
        size_of::<Transfer>(),
    ][i]
}
impl Map {
    fn drift(&mut self) {
        let mut count = 0;
        for i in 0..(self.nx * self.ny) as u32 {
            let flow = self.tile(i).flow;
            for j in (0..self.tile(i).len as usize).rev() {
                let mut o = self.tile(i).items[j];
                let p = self.plus(
                    o.p,
                    Point {
                        x: 6. * flow.x,
                        y: 6. * flow.y,
                    },
                );
                let n = self.at(p);
                if self.solid(p, 4.) {
                    continue;
                }
                o.p = p;
                if n == i {
                    unsafe { (*self.tiles.add(i as usize)).items[j] = o };
                    continue;
                }
                let dest = unsafe { &mut *self.tiles.add(n as usize) };
                if dest.len + dest.incoming >= 5 {
                    continue;
                }
                dest.incoming += 1;
                let src = unsafe { &mut *self.tiles.add(i as usize) };
                remove_item(&mut src.items, &mut src.len, j);
                unsafe { *self.transfers.add(count) = Transfer { item: o, dest: n } };
                count += 1;
            }
        }
        for i in 0..count {
            let e = unsafe { &*self.transfers.add(i) };
            let t = unsafe { &mut *self.tiles.add(e.dest as usize) };
            t.push(e.item);
            t.incoming -= 1;
        }
    }
}

#[no_mangle]
pub fn prepare(w: &mut Map, day: f64, season: f64) {
    w.tick += 1.;
    w.season = season;
    if w.flow != 0. && w.tick as u64 % 6 == 0 {
        w.drift()
    }
    for i in 0..w.nx * w.ny {
        let t = unsafe { &mut *w.tiles.add(i as usize) };
        t.first = END;
        t.dirty = 0;
        t.light = t.base * day;
        t.stock = (t.stock + 0.010).min(1.);
        if t.len < 4 && w.random() < 0.0046 * t.food * w.food / 100. * (1. - 0.28 * season) {
            let p = Point {
                x: ((i % w.nx) as f64 + w.random()) * TILE,
                y: ((i / w.nx) as f64 + w.random()) * TILE,
            };
            if !w.solid(p, 4.) {
                unsafe { (*w.tiles.add(i as usize)).push(Particle { p, rich: 0. }) }
            }
        }
    }
    w.max_radius = 0.;
    for i in (0..w.count).rev() {
        let id = unsafe { *w.order.add(i) };
        let b = unsafe { &mut *w.animals.add(id as usize) };
        b.home = w.at(b.pose.p);
        let t = unsafe { &mut *w.tiles.add(b.home as usize) };
        b.next = t.first;
        t.first = id;
        w.max_radius = w.max_radius.max(w.body(id).radius);
    }
}

// All plans use the same spatial index and pre-movement coordinates.
#[no_mangle]
pub fn plan(w: &Map, start: usize, end: usize) {
    for i in start..end {
        let id = unsafe { *w.order.add(i) };
        let g = w.body(id);
        let b = w.animal(id);
        let m = unsafe { &mut *w.minds.add(id as usize) };
        if m.last == 0. || (w.tick + g.id) as u64 % 6 == 0 {
            sense(w, id, m)
        }
        let next = unsafe { &mut *w.plans.add(id as usize) };
        next.home = b.home;
        next.next = b.next;
        next.age = b.age + 1.;
        next.cool = (b.cool - 1.).max(0.);
        next.flash = (b.flash - 1.).max(0.);
        next.kills = b.kills;
        next.energy = b.energy;
        next.old = b.pose.p;
        next.angle = b.pose.angle;
        let p = &mut next.pose;
        let omega = g.turn * m.out[0];
        p.angle = b.pose.angle + omega;
        let speed = g.speed * (m.out[1] - m.out[2].max(0.)).max(0.);
        next.cost = if w.balanced != 0. {
            g.cost + g.drag * speed * speed + g.angular * omega * omega
        } else {
            g.cost - 0.022 * (g.speed * g.speed - speed * speed) * unsafe { sqrt(g.n as f64) }
        };
        if b.pose.angle != p.angle {
            p.rotate(g)
        } else {
            *p = b.pose
        }
        let flow = w.tile(b.home).flow;
        p.p.x = wrap(next.old.x + p.co * speed + w.flow * flow.x, w.w);
        p.p.y = wrap(next.old.y + p.si * speed + w.flow * flow.y, w.h);
        w.shore(p, g, m, next.old, next.angle);
        next.safe = p.p;
    }
}

// Feed while workers only inspect the geometry and spatial links.
// Never borrow an entire mutable tile or animal across this barrier.
struct Meal<'a> {
    pose: &'a Pose,
    home: u32,
    energy: f64,
    flash: f64,
}
fn eat(w: &Map, b: &mut Meal, g: &Body, index: u32) {
    let tile = unsafe { w.tiles.add(index as usize) };
    let (items, len) = unsafe { (&mut (*tile).items, &mut (*tile).len) };
    for j in (0..*len as usize).rev() {
        let o = items[j];
        let d = w.diff(o.p, b.pose.p);
        if dist(d) > sq(g.radius + 5.) {
            continue;
        }
        for i in 0..g.n as usize {
            let c = b.pose.xy[i];
            if g.kinds[i] == MOUTH && sq(d.x - c.x) + sq(d.y - c.y) < sq(R + 6.) {
                remove_item(items, len, j);
                b.energy += if o.rich != 0. { 105. } else { 68. };
                b.flash = 4.;
                break;
            }
        }
    }
}
fn bite(w: &mut Map, a: &mut Animal, b: &mut Animal, attacker: u32, victim: u32, k: usize) {
    let m = unsafe { &*w.minds.add(attacker as usize) };
    if m.out[3] <= 0.
        || a.cool > 0.
        || b.energy <= 0.
        || (w.balanced == 0. && w.body(victim).role == 2)
        || b.age < 45.
        || a.energy <= 0.
    {
        return;
    }
    let guard = w.body(victim).guard[k] != 0;
    let strength = unsafe { sqrt(w.body(attacker).cutting) };
    let power = (0.60 + 0.19 * strength) * (if guard { 0.18 } else { 1. }) * w.prey / 100.;
    a.cool = if guard { 48. } else { 32. };
    a.flash = 5.;
    if w.random() > power {
        return;
    }
    let loss = b.energy.min(108. + 50. * strength);
    b.energy -= loss;
    b.flash = 7.;
    a.energy += loss * if w.balanced != 0. { 0.8 } else { 0.95 };
    if b.energy <= 0. {
        a.kills += 1.;
        w.kills += 1.;
        a.cool = 64.
    }
}
#[derive(Clone, Copy, Default)]
struct Hit {
    normal: Point,
    depth2: f64,
    attack_a: u8,
    attack_b: u8,
    b_first: bool,
}
#[derive(Clone, Copy, Default)]
struct Prediction {
    tile: usize,
    target: u32,
    hit: Hit,
}
// Each patch has five particle transfer slots and at most 600/384 animal
// slots on average. Drift completes in prepare(), so this arena is idle.
const _: () = assert!(size_of::<Prediction>() * 600 <= size_of::<Transfer>() * 5 * 384);

#[inline(always)]
fn overlap(w: &Map, a: &Pose, b: &Pose, ga: &Body, gb: &Body) -> Option<Hit> {
    let d = w.diff(b.p, a.p);
    if dist(d) > sq(ga.radius + gb.radius) {
        return None;
    }
    let left = d.x + b.x0 - 2. * R - 1e-9;
    let right = d.x + b.x1 + 2. * R + 1e-9;
    let top = d.y + b.y0 - 2. * R - 1e-9;
    let bottom = d.y + b.y1 + 2. * R + 1e-9;
    if a.x1 < left || a.x0 > right || a.y1 < top || a.y0 > bottom {
        return None;
    }
    let mut touched = false;
    let (mut attack_a, mut attack_b, mut b_first) = (u8::MAX, u8::MAX, false);
    let mut min = 4. * R * R;
    let mut normal = Point::default();
    for x in 0..ga.n as usize {
        let p = a.xy[x];
        if p.x < left || p.x > right || p.y < top || p.y > bottom {
            continue;
        }
        for y in 0..gb.n as usize {
            let q = b.xy[y];
            let v = Point {
                x: d.x + q.x - p.x,
                y: d.y + q.y - p.y,
            };
            let r = dist(v);
            if r > 4. * R * R {
                continue;
            }
            touched = true;
            // Each attack starts a cooldown, even if it misses. Preserve the
            // first target cell of each jaw and their original attack order.
            if ga.kinds[x] == FANG && attack_a == u8::MAX {
                attack_a = y as u8;
            }
            if gb.kinds[y] == FANG && attack_b == u8::MAX {
                b_first = attack_a == u8::MAX;
                attack_b = x as u8;
            }
            if r < min {
                min = r;
                normal = v
            }
        }
    }
    touched.then_some(Hit {
        normal,
        depth2: min,
        attack_a,
        attack_b,
        b_first,
    })
}

// A worker can certify the empty prefix of a row and its first contact.
// Later contacts depend on the displacement from that first one.
#[no_mangle]
pub fn predict(w: &Map, start: usize, end: usize) {
    for row in start..end {
        let i = unsafe { *w.order.add(row) };
        let a = unsafe { &(*w.plans.add(i as usize)).pose };
        let ga = w.body(i);
        let mut result = Prediction {
            target: END,
            ..Prediction::default()
        };
        'neighbors: for (tile, &idx) in w.tile(w.at(a.p)).near.iter().enumerate() {
            let mut j = w.tile(idx).first;
            while j != END {
                let b = unsafe { w.plans.add(j as usize) };
                let gb = w.body(j);
                if gb.id > ga.id {
                    if let Some(hit) = overlap(w, a, unsafe { &(*b).pose }, ga, gb) {
                        result = Prediction {
                            tile,
                            target: j,
                            hit,
                        };
                        break 'neighbors;
                    }
                }
                j = unsafe { (*b).next };
            }
        }
        unsafe { *w.transfers.cast::<Prediction>().add(row) = result }
    }
}
#[inline]
fn resolve(w: &mut Map, i: u32, j: u32, hit: Hit, parallel: bool) {
    let (a, b, ga, gb) = unsafe {
        (
            &mut *w.animals.add(i as usize),
            &mut *w.animals.add(j as usize),
            &*w.bodies.add(i as usize),
            &*w.bodies.add(j as usize),
        )
    };
    unsafe {
        (*w.minds.add(i as usize)).touch = 1.;
        (*w.minds.add(j as usize)).touch = 1.;
    }
    if hit.b_first {
        bite(w, b, a, j, i, hit.attack_b as usize)
    }
    if hit.attack_a != u8::MAX {
        bite(w, a, b, i, j, hit.attack_a as usize)
    }
    if !hit.b_first && hit.attack_b != u8::MAX {
        bite(w, b, a, j, i, hit.attack_b as usize)
    }
    let normal = hit.normal;
    let min = hit.depth2;
    if min < 4. * R * R {
        // Only b can be encountered again by a later row. Any neighborhood
        // that contains its original bucket must use the live coordinates.
        if parallel {
            for t in w.tile(b.home).near {
                unsafe { (*w.tiles.add(t as usize)).dirty = 1 }
            }
        }
        let dist = if min == 0. {
            0.001
        } else {
            unsafe { sqrt(min) }
        };
        let push = (2. * R - dist + 0.05) / dist;
        let f = gb.n as f64 / (ga.n + gb.n) as f64;
        a.pose.p = w.plus(
            a.pose.p,
            Point {
                x: -normal.x * push * f,
                y: -normal.y * push * f,
            },
        );
        b.pose.p = w.plus(
            b.pose.p,
            Point {
                x: normal.x * push * (1. - f),
                y: normal.y * push * (1. - f),
            },
        );
    }
}
#[no_mangle]
pub fn feed(w: &Map) {
    // Shared resources, collision pairs and RNG always follow birth order.
    for j in 0..w.count {
        let i = unsafe { *w.order.add(j) };
        let g = w.body(i);
        let ptr = unsafe { w.plans.add(i as usize) };
        let b = unsafe {
            &mut Meal {
                pose: &(*ptr).pose,
                home: (*ptr).home,
                energy: (*ptr).energy,
                flash: (*ptr).flash,
            }
        };
        if g.leaf > 0. {
            let ptr = unsafe { w.tiles.add(b.home as usize) };
            let (light, stock) = unsafe { ((*ptr).light, &mut (*ptr).stock) };
            let amount =
                g.leaf * light * (0.11 + 0.89 * *stock) * w.sun / 100. * (1. + 0.33 * w.season);
            b.energy += amount;
            *stock = (*stock - amount * if w.balanced != 0. { 0.011 } else { 0.016 }).max(0.);
        }
        if g.role == 1 {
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
                let near = w.tile(b.home).near;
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
        unsafe {
            (*ptr).energy = b.energy - (*ptr).cost;
            (*ptr).flash = b.flash;
        }
    }
}

#[no_mangle]
pub fn commit(w: &mut Map, parallel: bool) {
    core::mem::swap(&mut w.animals, &mut w.plans);
    for j in 0..w.count {
        let i = unsafe { *w.order.add(j) };
        let a = w.animal(i);
        let start = w.at(a.pose.p);
        unsafe { (*w.tiles.add(a.home as usize)).first = a.next }
        let near = w.tile(start).near;
        let mut from = 0;
        let mut resume = None;
        if parallel && w.tile(start).dirty == 0 && a.pose.p.x == a.safe.x && a.pose.p.y == a.safe.y
        {
            let prediction = unsafe { *w.transfers.cast::<Prediction>().add(j) };
            if prediction.target == END {
                continue;
            }
            from = prediction.tile;
            resume = Some(w.animal(prediction.target).next);
            resolve(w, i, prediction.target, prediction.hit, true);
        }
        for &idx in &near[from..] {
            let mut other = resume.take().unwrap_or_else(|| w.tile(idx).first);
            while other != END {
                if let Some(hit) = overlap(
                    w,
                    &w.animal(i).pose,
                    &w.animal(other).pose,
                    w.body(i),
                    w.body(other),
                ) {
                    resolve(w, i, other, hit, parallel)
                }
                other = w.animal(other).next;
            }
        }
    }
    w.dead = 0;
    w.parents = 0;
    let mut n = 0;
    for j in 0..w.count {
        let i = unsafe { *w.order.add(j) };
        let b = unsafe { &mut *w.animals.add(i as usize) };
        let m = unsafe { &mut *w.minds.add(i as usize) };

        let g = w.body(i);
        if b.pose.p.x != b.safe.x || b.pose.p.y != b.safe.y {
            w.shore(&mut b.pose, g, m, b.old, b.angle);
        }
        b.v = w.diff(b.pose.p, b.old);
        let birth = g.birth;
        if b.energy <= 0. || b.age > g.life {
            unsafe { *w.events.add(w.dead) = i };
            w.dead += 1;
            let idx = w.at(b.pose.p);
            if w.tile(idx).len < 5 && w.random() < 0.55 && !w.solid(b.pose.p, 4.) {
                unsafe {
                    (*w.tiles.add(idx as usize)).push(Particle {
                        p: b.pose.p,
                        rich: 1.,
                    })
                }
            }
        } else {
            unsafe { *w.order.add(n) = i };
            n += 1;
            if b.energy >= 1.48 * birth && b.age > 130. && m.out[4] > 0. {
                w.parents += 1;
                unsafe { *w.events.add(w.count + w.parents - 1) = i };
            } else {
                b.energy = b.energy.min(1.7 * birth)
            }
        }
    }
    // Parent candidates were staged after the old population, so the death
    // and parent queues stay disjoint even when many animals die on one tick.
    unsafe { core::ptr::copy(w.events.add(w.count), w.events.add(w.dead), w.parents) }
    w.count = n;
}
