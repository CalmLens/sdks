# Synapse with the CalmLens module installed. Build from this directory:
#   docker build -t synapse-calmlens .
# then run it as you run matrixdotorg/synapse, with the module in homeserver.yaml.
ARG SYNAPSE_VERSION=latest
FROM matrixdotorg/synapse:${SYNAPSE_VERSION}
COPY pyproject.toml README.md LICENSE /tmp/calmlens-synapse/
COPY calmlens_synapse /tmp/calmlens-synapse/calmlens_synapse
RUN pip install --no-cache-dir /tmp/calmlens-synapse && rm -rf /tmp/calmlens-synapse
