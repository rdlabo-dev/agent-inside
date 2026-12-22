"""The official controller starts fresh Python interpreters for workers."""

import os

if os.getenv("INSIDE_TAU_TARGET"):
    from bridge import register

    register()
