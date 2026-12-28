use semantic_golf::parse;
use std::{
    hint::black_box,
    io::{self, BufRead},
    time::Instant,
};
fn main() {
    let n: u8 = std::env::args().nth(1).unwrap().parse().unwrap();
    if std::env::args().nth(2).is_some() {
        let s = "17匹のかえる、3羽の鳥、5 kg, 17 frogs; 20円以下。"
            .chars()
            .cycle()
            .take(256)
            .collect::<String>();
        let mut v = Vec::new();
        let mut count = 0;
        for _ in 0..10500 {
            let t = Instant::now();
            if n != 255 {
                parse(black_box(&s), n, &mut |_, _, _, _, _| count += 1);
            }
            v.push(t.elapsed().as_nanos());
        }
        let v = &mut v[500..];
        v.sort_unstable();
        println!(
            "{} {} {} {} {}",
            v[5000],
            v[9500],
            v[9900],
            10000000000000u128 / v.iter().sum::<u128>(),
            count
        );
        return;
    }
    for line in io::stdin().lock().lines() {
        let s = line.unwrap();
        let mut row = String::new();
        parse(&s, n, &mut |k, a, b, c, d| {
            use std::fmt::Write;
            write!(&mut row, "{k},{a},{b},{c},{d} ").unwrap();
        });
        println!("{row}");
    }
}
