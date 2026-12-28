pub type Emit<'a> = dyn FnMut(&str, usize, usize, usize, usize) + 'a;
