<?php
$abi = FFI::cdef(file_get_contents(__DIR__ . '/turn.h'), 'libinside_turn.so');
assert(!$abi->turn_allows(0, 0, NAN, 1));
assert($abi->turn_allows(0, 0, NAN, NAN));
$turn = $abi->turn_open();
try {
    assert($abi->turn_media_type($turn, 'Audio/WAV', 9) === 'audio/wav');
    assert($abi->turn_stream('*/*', 3) === 0);
    assert($abi->turn_stream('text/event-stream', 17) === 1);
    assert($abi->turn_stream('text/plain', 10) === -1);
    assert($abi->turn_usage(2, 3) === 5.0);
    assert(is_nan($abi->turn_usage(NAN, 1)));
    assert($abi->turn_describe($turn, 'stock', 5, '{}', 2) === 'stock');
    $typed = '{"type":"string"}';
    assert($abi->turn_describe($turn, 'stock', 5, $typed, strlen($typed)) === "stock\nOutput: $typed");
    assert($abi->turn_valid_filename('予約.pdf', strlen('予約.pdf')));
    $question = '{"question":" hi "}';
    assert(strlen($question) <= $abi->turn_body_limit());
    assert($abi->turn_chat_request($turn, $question, strlen($question), true, false, false) === '{"question":"hi"}');
    $conflict = $abi->turn_chat_request($turn, $question, strlen($question), false, true, true);
    $reason = json_decode($conflict)->error;
    assert($abi->turn_chat_status($reason, strlen($reason)) === 409);
    $tools = fgets(STDIN);
    echo $abi->turn_catalog($turn, $tools, strlen($tools)), PHP_EOL;
    while (($line = fgets(STDIN)) !== false) {
        echo $abi->turn_step($turn, $line, strlen($line)), PHP_EOL;
    }
} finally {
    $abi->turn_close($turn);
}
