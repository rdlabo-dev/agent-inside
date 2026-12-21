from inspect import isawaitable


async def resolve(value):
    return await value if isawaitable(value) else value


class ChoiceReviewer:
    """Text reviewer that takes its choices from the turn."""

    def __init__(self, review):
        self.review = review
