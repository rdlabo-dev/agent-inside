from inspect import isawaitable


async def resolve(value):
    return await value if isawaitable(value) else value
