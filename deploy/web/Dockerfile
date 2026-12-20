# The image contains source and tools only. Even the dependency install runs behind egress.
FROM public.ecr.aws/aws-cli/aws-cli:2.44.5@sha256:ac9e777bb646806860458cb4f10d89301e3208f3c0e8d44dc20fc47af12d0835 AS aws
FROM node:24-bookworm@sha256:94e2ee3f505eff24c7ce2b866a6df9285f9652c42c9beefd1070ec3effc13e1f AS base
RUN --network=none install -d -m 2770 -g 10082 /state && install -d -o 10081 -g 10082 /mirror
WORKDIR /opt/deploy
COPY deploy/web/*.py ./
# Pin each worker to its actual checkout, including across container restarts.
ARG SOURCE_COMMIT
ENV SOURCE_COMMIT=$SOURCE_COMMIT
RUN --network=none python3 -B -c 'import os, state; state.revision(os.environ["SOURCE_COMMIT"])'
ENTRYPOINT ["python3", "-u", "-B"]

FROM base AS mirror
USER 10081:10082
CMD ["mirror.py"]

FROM base AS deployer
COPY --from=aws /usr/local/aws-cli/v2/2.44.5/dist /opt/aws
COPY deploy/web/build.sh deploy/web/aws-config /opt/deploy/
COPY --chown=node:node . /web
RUN --network=none /opt/aws/aws --version && chown node:node /web
CMD ["deployer.py"]
