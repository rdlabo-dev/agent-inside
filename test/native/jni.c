#include <jni.h>
#include <stdint.h>
#include <string.h>
#include "turn.h"

// Use byte arrays throughout. JNI strings use modified UTF-8.
JNIEXPORT jlong JNICALL Java_Replay_open(JNIEnv *env, jobject self) {
    return (jlong)(intptr_t)turn_open();
}

JNIEXPORT void JNICALL Java_Replay_close(JNIEnv *env, jobject self, jlong id) {
    turn_close((Turn *)(intptr_t)id);
}

JNIEXPORT jbyteArray JNICALL Java_Replay_invoke(JNIEnv *env, jobject self, jlong id, jbyteArray input, jboolean catalog) {
    jsize size = (*env)->GetArrayLength(env, input);
    jbyte *data = (*env)->GetByteArrayElements(env, input, NULL);
    if (!data) return NULL;
    const char *reply = (catalog ? turn_catalog : turn_step)((Turn *)(intptr_t)id, (const char *)data, size);
    (*env)->ReleaseByteArrayElements(env, input, data, JNI_ABORT);
    if (!reply) return NULL;
    size_t len = strlen(reply);
    if (len > INT32_MAX) return NULL;
    jbyteArray result = (*env)->NewByteArray(env, (jsize)len);
    if (result) (*env)->SetByteArrayRegion(env, result, 0, (jsize)len, (const jbyte *)reply);
    return result;
}
