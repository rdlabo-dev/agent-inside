use std::io::{self, BufRead};

fn main() {
    let mut lines = io::stdin().lock().lines();
    let limits = std::env::args().nth(1).unwrap();
    let mut turn = turn_probe::Turn::configured(&limits, &lines.next().unwrap().unwrap()).unwrap();
    for receipt in lines {
        println!("{}", turn.step_json(&receipt.unwrap()).unwrap());
    }
}
