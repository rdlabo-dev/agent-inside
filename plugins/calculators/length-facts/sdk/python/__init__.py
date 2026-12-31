from ._runtime import Calculator, calculator


def length_facts() -> Calculator:
    """Check a single length bound per reading, leaving selection and availability to the app."""
    return calculator("length-facts")
