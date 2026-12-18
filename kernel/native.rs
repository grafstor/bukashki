// Node-API adapter for the same Rust physics as the browser. The coordinator
// builds this private arena from a validated World. Files never contain pointers.
// A synchronous call borrows the arena only until control returns to Node.
use super::*;
use std::ffi::{c_char, c_void};
use std::ptr::{null, null_mut};
use std::sync::OnceLock;
type Handle = *mut c_void;
type MathFn = unsafe extern "C" fn(f64) -> f64;
static MATH: OnceLock<[MathFn; 3]> = OnceLock::new();
extern "C" {
    fn dlsym(lib: Handle, name: *const c_char) -> Handle;
    fn napi_get_cb_info(
        env: Handle,
        info: Handle,
        n: *mut usize,
        args: *mut Handle,
        receiver: *mut Handle,
        data: *mut Handle,
    ) -> i32;
    fn napi_get_typedarray_info(
        env: Handle,
        value: Handle,
        kind: *mut i32,
        len: *mut usize,
        data: *mut Handle,
        buffer: *mut Handle,
        offset: *mut usize,
    ) -> i32;
    fn napi_get_value_double(env: Handle, value: Handle, out: *mut f64) -> i32;
    fn napi_create_function(
        env: Handle,
        name: *const c_char,
        len: usize,
        callback: unsafe extern "C" fn(Handle, Handle) -> Handle,
        data: Handle,
        out: *mut Handle,
    ) -> i32;
    fn napi_throw_error(env: Handle, code: *const c_char, message: *const c_char) -> i32;
}
#[inline]
pub unsafe fn sin(x: f64) -> f64 {
    MATH.get().unwrap()[0](x)
}
#[inline]
pub unsafe fn cos(x: f64) -> f64 {
    MATH.get().unwrap()[1](x)
}
#[inline]
pub unsafe fn tanh(x: f64) -> f64 {
    MATH.get().unwrap()[2](x)
}

// This is the 32-bit wire representation shared with WebAssembly. Rebase
// offsets on each call, so no native pointer is stored in shared JS memory.
#[repr(C)]
struct Header {
    nx: u32,
    ny: u32,
    count: u32,
    rng: u32,
    dead: u32,
    parents: u32,
    #[cfg(shoals)]
    cfg: [f64; 17],
    #[cfg(not(shoals))]
    cfg: [f64; 12],
    offset: [u32; 10],
    colors: [[f64; 3]; 9],
    #[cfg(shoals)]
    cycle: f64,
    #[cfg(shoals)]
    high_power: f64,
}
#[cfg(not(shoals))]
const _: () = {
    assert!(size_of::<Header>() == 376 && size_of::<Tile>() == 248);
    assert!(size_of::<Rock>() == 24 && size_of::<Animal>() == 568);
    assert!(size_of::<Body>() == 744 && size_of::<Eye>() == 248);
    assert!(size_of::<Mind>() == 216 && size_of::<Transfer>() == 32);
};
#[cfg(shoals)]
const _: () = {
    assert!(size_of::<Header>() == 432 && size_of::<Tile>() == 400);
    assert!(size_of::<Rock>() == 24 && size_of::<Animal>() == 776);
    assert!(size_of::<Body>() == 1512 && size_of::<Eye>() == 248);
    assert!(size_of::<Mind>() == 256 && size_of::<Route>() == 48);
};
unsafe fn dispatch(env: Handle, info: Handle) -> Option<()> {
    let mut args = [null_mut(); 5];
    let mut argc = args.len();
    if napi_get_cb_info(
        env,
        info,
        &mut argc,
        args.as_mut_ptr(),
        null_mut(),
        null_mut(),
    ) != 0
        || !(argc == 4 || (cfg!(shoals) && argc == 5))
    {
        return None;
    }
    let (mut kind, mut len, mut data) = (0, 0, null_mut());
    if napi_get_typedarray_info(
        env,
        args[0],
        &mut kind,
        &mut len,
        &mut data,
        null_mut(),
        null_mut(),
    ) != 0
        || kind != 1
        || data.is_null()
        || data as usize % 8 != 0
        || len < size_of::<Header>()
    {
        return None;
    }
    let mut params = [0.; 3];
    for i in 0..3 {
        if napi_get_value_double(env, args[i + 1], &mut params[i]) != 0 {
            return None;
        }
    }
    #[cfg(shoals)]
    {
        let mut threads = 1.;
        if argc == 5 && napi_get_value_double(env, args[4], &mut threads) != 0 {
            return None;
        }
        execute(data.cast(), len, params, threads as usize)
    }
    #[cfg(not(shoals))]
    execute(data.cast(), len, params)
}
#[cfg(not(shoals))]
unsafe fn execute(data: *mut u8, len: usize, params: [f64; 3]) -> Option<()> {
    let base = data.cast::<u8>();
    let header = base.cast::<Header>();
    let h = &*header;
    let (nx, ny, count) = (h.nx as usize, h.ny as usize, h.count as usize);
    if !matches!(nx, 24 | 48 | 96 | 192) || ny * 3 != nx * 2 {
        return None;
    }
    let tiles = nx * ny;
    let cap = 600 * (nx / 24) * (nx / 24);
    let offset = h.offset.map(|p| p as usize);
    let sizes = [
        tiles * 248,
        0,
        cap * 568,
        cap * 744,
        cap * 24 * 248,
        cap * 216,
        cap * 568,
        cap * 4,
        cap * 8,
        tiles * 5 * 32,
    ];
    if count > cap
        || offset
            .iter()
            .zip(sizes)
            .any(|(&o, n)| o % 8 != 0 || o < size_of::<Header>() || o + n > len)
    {
        return None;
    }
    let p = offset.map(|off| base.add(off));
    let [tick, sun, food, prey, flow, balanced, seasons, kills, max_radius, w, hgt, season] = h.cfg;
    let mut m = Map {
        nx,
        ny,
        count,
        rng: h.rng,
        dead: h.dead as usize,
        parents: h.parents as usize,
        tick,
        sun,
        food,
        prey,
        flow,
        balanced,
        seasons,
        kills,
        max_radius,
        w,
        h: hgt,
        season,
        tiles: p[0].cast(),
        rocks: p[1].cast(),
        animals: p[2].cast(),
        bodies: p[3].cast(),
        eyes: p[4].cast(),
        minds: p[5].cast(),
        plans: p[6].cast(),
        order: p[7].cast(),
        events: p[8].cast(),
        transfers: p[9].cast(),
        colors: h.colors,
    };
    let [op, a, b] = params;
    match op as usize {
        0 => {
            prepare(&mut m, a, b);
            let dst = &mut *header;
            dst.cfg[0] = m.tick;
            dst.cfg[8] = m.max_radius;
            dst.cfg[11] = m.season;
            dst.rng = m.rng;
        }
        1 if a >= 0. && a <= b && b <= count as f64 => plan(&m, a as usize, b as usize),
        3 if a >= 0. && a <= b && b <= count as f64 => predict(&m, a as usize, b as usize),
        4 => feed(&m),
        2 => {
            commit(&mut m, a != 0.);
            let dst = &mut *header;
            dst.offset.swap(2, 6);
            dst.count = m.count as u32;
            dst.dead = m.dead as u32;
            dst.parents = m.parents as u32;
            dst.cfg[7] = m.kills;
            dst.rng = m.rng;
        }
        _ => return None,
    }
    Some(())
}

// v6 processes up to six ticks of one arena per call. The native scratch
// buffer is private to the calling thread. Only live slots are initialized
// and copied back if the last tick left them outside the caller's arena.
#[cfg(shoals)]
unsafe fn execute(base: *mut u8, len: usize, params: [f64; 3], threads: usize) -> Option<()> {
    if !(1..=8).contains(&threads) {
        return None;
    }
    let h = &mut *base.cast::<Header>();
    let (nx, ny, count) = (h.nx as usize, h.ny as usize, h.count as usize);
    let [steps, first, slots] = params;
    let cap = slots as usize;
    if !matches!(nx, 24 | 48 | 96 | 192 | 384)
        || ny * 3 != nx * 2
        || cap > 600 * (nx / 24) * (nx / 24)
        || count > cap
        || !(1..=6).contains(&(steps as usize))
    {
        return None;
    }
    let offset = h.offset.map(|p| p as usize);
    let schools = offset[9];
    let sizes = [
        nx * ny * size_of::<Tile>(),
        0,
        cap * size_of::<Animal>(),
        cap * 1512,
        cap * 24 * 248,
        cap * 256,
        cap * 4,
        cap * 4,
        schools * 48 + nx * ny / 8,
    ];
    let mut end = size_of::<Header>();
    for (&o, n) in offset.iter().zip(sizes) {
        if o % 8 != 0 || o < end || o + n > len {
            return None;
        }
        end = o + n;
    }
    let p = |i: usize| base.add(offset[i]);
    let [tick, sun, food, prey, flow, max_radius, w, height, kills, shed, grazed, carcasses, harvested, scavenged, recycled, strikes, blocked] =
        h.cfg;
    let mut m = Map {
        nx,
        ny,
        count,
        rng: h.rng,
        dead: 0,
        parents: 0,
        tick,
        sun,
        food,
        prey,
        flow,
        max_radius,
        w,
        h: height,
        kills,
        shed,
        grazed,
        carcasses,
        harvested,
        scavenged,
        recycled,
        strikes,
        blocked,
        tiles: p(0).cast(),
        rocks: p(1).cast(),
        animals: p(2).cast(),
        bodies: p(3).cast(),
        eyes: p(4).cast(),
        minds: p(5).cast(),
        order: p(6).cast(),
        events: p(7).cast(),
        routes: p(8).cast(),
        schools,
        colors: h.colors,
        cycle: h.cycle,
        high_power: h.high_power,
    };
    #[cfg(target_os = "macos")]
    if threads > 1 && count >= 256 {
        thread_local! {
            static SCRATCH: std::cell::RefCell<Vec<std::mem::MaybeUninit<Animal>>> =
                const { std::cell::RefCell::new(Vec::new()) };
        }
        SCRATCH.with_borrow_mut(|buf| {
            if buf.len() < cap {
                buf.resize_with(cap, std::mem::MaybeUninit::uninit);
            }
            let start = m.animals;
            super::step_batch(
                &mut m,
                steps as usize,
                first != 0.,
                threads,
                buf.as_mut_ptr().cast(),
            );
            if m.animals != start {
                for &id in core::slice::from_raw_parts(m.order, m.count) {
                    let i = id as usize;
                    std::ptr::copy_nonoverlapping(m.animals.add(i), start.add(i), 1);
                }
            }
        });
    } else {
        super::run(&mut m, steps as usize, first != 0.);
    }
    #[cfg(not(target_os = "macos"))]
    super::run(&mut m, steps as usize, first != 0.);
    h.cfg[0] = m.tick;
    h.cfg[8..].copy_from_slice(&[
        m.kills,
        m.shed,
        m.grazed,
        m.carcasses,
        m.harvested,
        m.scavenged,
        m.recycled,
        m.strikes,
        m.blocked,
    ]);
    h.count = m.count as u32;
    h.dead = m.dead as u32;
    h.parents = m.parents as u32;
    h.rng = m.rng;
    Some(())
}
unsafe extern "C" fn run(env: Handle, info: Handle) -> Handle {
    if dispatch(env, info).is_none() {
        napi_throw_error(env, null(), c"Invalid ocean kernel call".as_ptr());
    }
    null_mut()
}
#[no_mangle]
pub unsafe extern "C" fn napi_register_module_v1(env: Handle, _exports: Handle) -> Handle {
    // Match Math.sin/cos/tanh exactly. Platform libm can differ in the last
    // bit. V8's C++ exports are optional, so fail cleanly on unsupported Node.
    #[cfg(target_os = "macos")]
    let lib = (-2isize) as Handle;
    #[cfg(not(target_os = "macos"))]
    let lib = null_mut();
    let symbols = [
        c"_ZN2v84base7ieee7543sinEd",
        c"_ZN2v84base7ieee7543cosEd",
        c"_ZN2v84base7ieee7544tanhEd",
    ];
    let funcs = symbols.map(|s| dlsym(lib, s.as_ptr()));
    if funcs.contains(&null_mut()) {
        napi_throw_error(
            env,
            null(),
            c"V8 math symbols unavailable, use Wasm".as_ptr(),
        );
        return null_mut();
    }
    MATH.get_or_init(|| funcs.map(|p| std::mem::transmute::<Handle, MathFn>(p)));
    let mut result = null_mut();
    napi_create_function(env, c"tick".as_ptr(), 4, run, null_mut(), &mut result);
    result
}
