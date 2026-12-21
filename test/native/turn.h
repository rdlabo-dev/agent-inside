#pragma once
#include <stdint.h>
#include <stdbool.h>
#include <stddef.h>

// A handle has one owner. Serialize all access and close exactly once.
// Inputs are UTF-8 spans valid for the duration of the call. Copy the
// returned UTF-8 JSON before the next call. NULL signals failure.
typedef struct TurnHandle TurnHandle;
TurnHandle *turn_open(uint32_t steps, const char *catalog, size_t length);
TurnHandle *turn_configured(const char *limits, size_t limits_len,
                            const char *catalog, size_t catalog_len, bool watch);
bool turn_can_classify(const TurnHandle *handle);
bool turn_auto_classify(const TurnHandle *handle, bool single_model, bool public_output, bool steered);
// Immutable process-lifetime JSON with host limits and classification/handoff instructions.
const char *turn_policy(void);
const char *turn_step(TurnHandle *handle, const char *receipt, size_t length);
// On interruption, submit an unrecorded provider receipt or NULL and receive terminal events.
const char *turn_finish(TurnHandle *handle, bool cancelled, const char *pending, size_t length);
// Summary and individual attempts, including after a failed step or interruption.
const char *turn_usage(TurnHandle *handle);
// Measure escaped UTF-8 bytes, including one delimiter per turn. -1 requests another measurement.
int32_t turn_batch_length(size_t total, size_t measured, size_t bytes);
size_t turn_summary_space(size_t before, size_t empty);
size_t turn_summary_target(size_t available);
bool turn_admit_checkpoint(bool advanced, size_t before, size_t after);
// JSON [prior, selected] holds only verbatim, reviewed user statements.
const char *turn_retain_statements(TurnHandle *handle, const char *data, size_t length);
void turn_close(TurnHandle *handle);
