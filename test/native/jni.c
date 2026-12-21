#include "turn.h"
#include <jni.h>
#include <string.h>

JNIEXPORT jlong JNICALL Java_Replay_open(JNIEnv *env, jobject owner, jlong steps, jbyteArray json) {
    if (!json || steps < 0 || steps > UINT32_MAX) return 0;
    jbyte *bytes = (*env)->GetByteArrayElements(env, json, NULL);
    if (!bytes) return 0;
    TurnHandle *turn = turn_open((uint32_t)steps, (const char *)bytes, (*env)->GetArrayLength(env, json));
    (*env)->ReleaseByteArrayElements(env, json, bytes, JNI_ABORT);
    return (jlong)(intptr_t)turn;
}

JNIEXPORT jlong JNICALL Java_Replay_configured(JNIEnv *env, jobject owner, jbyteArray limits, jbyteArray catalog) {
    jbyte *config = (*env)->GetByteArrayElements(env, limits, NULL);
    if (!config) return 0;
    jbyte *tools = (*env)->GetByteArrayElements(env, catalog, NULL);
    TurnHandle *turn = NULL;
    if (tools) {
        turn = turn_configured((const char *)config, (*env)->GetArrayLength(env, limits),
                               (const char *)tools, (*env)->GetArrayLength(env, catalog), true);
        (*env)->ReleaseByteArrayElements(env, catalog, tools, JNI_ABORT);
    }
    (*env)->ReleaseByteArrayElements(env, limits, config, JNI_ABORT);
    return (jlong)(intptr_t)turn;
}

JNIEXPORT jboolean JNICALL Java_Replay_canClassify(JNIEnv *env, jobject owner, jlong handle) {
    return turn_can_classify((TurnHandle *)(intptr_t)handle);
}

JNIEXPORT jboolean JNICALL Java_Replay_autoClassify(JNIEnv *env, jobject owner, jlong handle, jboolean single, jboolean public_output, jboolean steered) {
    return turn_auto_classify((TurnHandle *)(intptr_t)handle, single, public_output, steered);
}

static jbyteArray copy_json(JNIEnv *env, const char *reply) {
    if (!reply) return NULL;
    size_t size = strlen(reply);
    if (size > INT32_MAX) return NULL;
    jbyteArray result = (*env)->NewByteArray(env, (jsize)size);
    if (result) (*env)->SetByteArrayRegion(env, result, 0, (jsize)size, (const jbyte *)reply);
    return result;
}

JNIEXPORT jint JNICALL Java_Replay_batchLength(JNIEnv *env, jobject owner, jint total, jint measured, jint bytes) {
    return turn_batch_length(total, measured, bytes);
}

JNIEXPORT jint JNICALL Java_Replay_summarySpace(JNIEnv *env, jobject owner, jint before, jint empty) {
    return (jint)turn_summary_space(before, empty);
}

JNIEXPORT jint JNICALL Java_Replay_summaryTarget(JNIEnv *env, jobject owner, jint available) {
    return (jint)turn_summary_target(available);
}

JNIEXPORT jboolean JNICALL Java_Replay_admit(JNIEnv *env, jobject owner, jboolean advanced, jint before, jint after) {
    return turn_admit_checkpoint(advanced, before, after);
}

JNIEXPORT jbyteArray JNICALL Java_Replay_retain(JNIEnv *env, jobject owner, jlong handle, jbyteArray json) {
    jbyte *bytes = (*env)->GetByteArrayElements(env, json, NULL);
    if (!bytes) return NULL;
    const char *reply = turn_retain_statements((TurnHandle *)(intptr_t)handle, (const char *)bytes,
                                               (*env)->GetArrayLength(env, json));
    (*env)->ReleaseByteArrayElements(env, json, bytes, JNI_ABORT);
    return copy_json(env, reply);
}

JNIEXPORT jbyteArray JNICALL Java_Replay_policy(JNIEnv *env, jobject owner) {
    return copy_json(env, turn_policy());
}

JNIEXPORT jbyteArray JNICALL Java_Replay_usage(JNIEnv *env, jobject owner, jlong handle) {
    return copy_json(env, turn_usage((TurnHandle *)(intptr_t)handle));
}

JNIEXPORT jbyteArray JNICALL Java_Replay_submit(JNIEnv *env, jobject owner, jlong handle, jbyteArray json, jboolean cancel) {
    TurnHandle *turn = (TurnHandle *)(intptr_t)handle;
    if (!json) return cancel ? copy_json(env, turn_finish(turn, true, NULL, 0)) : NULL;
    jbyte *bytes = (*env)->GetByteArrayElements(env, json, NULL);
    if (!bytes) return NULL;
    size_t length = (*env)->GetArrayLength(env, json);
    const char *reply = cancel ? turn_finish(turn, true, (const char *)bytes, length)
                               : turn_step(turn, (const char *)bytes, length);
    (*env)->ReleaseByteArrayElements(env, json, bytes, JNI_ABORT);
    return copy_json(env, reply);
}

JNIEXPORT void JNICALL Java_Replay_close(JNIEnv *env, jobject owner, jlong handle) {
    turn_close((TurnHandle *)(intptr_t)handle);
}
