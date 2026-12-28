use std::io::{self, Read};

fn main() -> io::Result<()> {
    let mut input = String::new();
    io::stdin()
        .take(msp::LIMIT as u64 + 1)
        .read_to_string(&mut input)?;
    let result = msp::parse(&input, msp::Mode::Graph)
        .ok_or_else(|| io::Error::other("Input exceeds the UTF-8 byte limit"))?;
    println!("{}", result.json());
    Ok(())
}
