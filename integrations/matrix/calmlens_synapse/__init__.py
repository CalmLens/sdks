"""CalmLens moderation for Synapse: add ``calmlens_synapse.CalmLensModule`` to ``modules`` in
``homeserver.yaml``."""

from .config import Config, ConfigError, parse_config
from .module import CalmLensModule

__all__ = ["CalmLensModule", "Config", "ConfigError", "parse_config"]
