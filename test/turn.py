import logging


def capture():
    turn = {}

    class Record(logging.Handler):
        def emit(self, record):
            if record.agent_inside["event"] == "turn":
                turn.clear()
                turn.update(record.agent_inside)

    logger = logging.Logger("capture", logging.DEBUG)
    logger.addHandler(Record())
    return logger, turn
