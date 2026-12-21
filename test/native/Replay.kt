object Replay {
    external fun open(): Long
    external fun invoke(id: Long, input: ByteArray, catalog: Boolean): ByteArray
    external fun close(id: Long)

    @JvmStatic fun main(args: Array<String>) {
        System.loadLibrary("replay")
        val turn = open()
        try {
            System.`in`.bufferedReader(Charsets.UTF_8).lineSequence().forEachIndexed { i, line ->
                System.out.write(invoke(turn, line.toByteArray(), i == 0))
                System.out.write(10)
            }
        } finally {
            close(turn)
        }
    }
}
