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
    assert(!$abi->turn_accepts_files(true, true, false));
    assert($abi->turn_usage(2, 3) === 5.0);
    assert(is_nan($abi->turn_usage(NAN, 1)));
    assert($abi->turn_describe($turn, 'stock', 5, '{}', 2) === "stock\nOutput: {}");
    $facts = '{"fields":["id"],"input":{"properties":{"id":{"description":"Store"}}}}';
    assert($abi->turn_review_context($turn, $facts, strlen($facts)) === "\nParameters: " . '{"id":"Store"}');
    assert($abi->turn_valid_filename('予約.pdf', strlen('予約.pdf')));
    $question = '{"question":" hi "}';
    assert(strlen($question) <= $abi->turn_body_limit());
    assert($abi->turn_chat_request($turn, $question, strlen($question), true, false, false) === '{"question":"hi"}');
    $conflict = $abi->turn_chat_request($turn, $question, strlen($question), false, true, true);
    $reason = json_decode($conflict)->finishReason;
    assert($abi->turn_chat_status($reason, strlen($reason)) === 409);
    $terms = '{"summary":"Book?","revision":"private","changes":{"seats":2}}';
    $public = $abi->turn_public_preview($turn, $terms, strlen($terms));
    assert(json_decode($public, true) == ['summary' => 'Book?', 'changes' => ['seats' => 2]]);
    $decision = '{"count":1,"name":"review","truncated":false,"type":"choice","choice":"accept"}';
    assert($abi->turn_review_choice($turn, $decision, strlen($decision)) === 'accept');
    $tools = fgets(STDIN);
    $direct = $abi->turn_direct_catalog($turn, $tools, strlen($tools));
    assert(json_decode($direct, true) === [
        ['name' => 'book', 'source' => 'book'],
        ['name' => 'preview_book', 'source' => 'book'],
    ]);
    echo $abi->turn_catalog($turn, $tools, strlen($tools)), PHP_EOL;
    while (($line = fgets(STDIN)) !== false) {
        echo $abi->turn_step($turn, $line, strlen($line)), PHP_EOL;
    }
} finally {
    $abi->turn_close($turn);
}
