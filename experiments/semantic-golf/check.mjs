import {readFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
for (const [kind,stage] of [['golf',1],['full',14],['full',15],['full',16],['full',17],['full',18],['full',19],['full',20],['full',21],['full',22],['full',23]]) {
  let row=[]
  const {instance}=await WebAssembly.instantiate(readFileSync('target/'+kind+'.wasm'),{env:{emit(p,n,...args){
    row.push([new TextDecoder().decode(new Uint8Array(instance.exports.memory.buffer,p,n)),...args].join(','))
  }}})
  const {memory,INPUT,scan}=instance.exports
  for(const s of ['17匹のかえると3羽の鳥','Order #17','長さ：１２０cm','17 frogs','150 MHz','14 Prozent','7 년의','42 MByte/s','den 6 juli 2024','25 m entfernt','他在2023年12月31日出發','US$ 53','50%','12 месяцев','ครั้งที่ 3','१२ दिन','พ.ศ. 2543','عام 1998','4 años','८ लोग','2015年に','3 adet','🐸 ٣ kg','Price per person','≤ 123 kg','']) {
    const input=new TextEncoder().encode(s)
    new Uint8Array(memory.buffer,INPUT.value,input.length).set(input)
    row=[]
    assert.equal(scan(input.length,stage),1)
    assert.equal(row.join(' '),execFileSync('target/release/semantic-golf',[String(stage)],{input:s+'\n'}).toString().trim())
  }
  assert.equal(scan(65537,stage),0)
}
