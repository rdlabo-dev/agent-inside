// Private Linux probe. One owner per handle, never call concurrently. Close once.
// Readable UTF-8 spans are borrowed for the call. Invalid input stops the turn.
// Copy the NUL-terminated JSON result before the next call or close. Never free it.
typedef struct Turn Turn;
Turn *turn_open(void);
void turn_close(Turn *turn);
const char *turn_step(Turn *turn, const char *data, size_t length);
// NaN denotes unknown usage or an absent budget.
_Bool turn_allows(size_t question, size_t request, double used, double budget);
// Catalog takes an array of tool facts. Null means malformed input or a name collision.
const char *turn_catalog(Turn *turn, const char *data, size_t length);
const char *turn_review_context(Turn *turn, const char *data, size_t length);
const char *turn_describe(Turn *turn, const char *text, size_t length, const char *schema, size_t size);
// Unknown or invalid counts propagate as NaN.
double turn_usage(double left, double right);
const char *turn_media_type(Turn *turn, const char *data, size_t length);
// Accept field value (use */* when absent). -1 = not acceptable, 0 = JSON, 1 = SSE.
int turn_stream(const char *data, size_t length);
_Bool turn_accepts_files(_Bool text_only, _Bool has_tools, _Bool reviewing);
