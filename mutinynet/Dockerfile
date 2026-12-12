# Mutinynet's version of Bitcoin Core: a public test network with a block every 30 seconds.
# The programs need glibc, so the final image is distroless instead of Alpine: no shell, no root.
FROM alpine:3.23 AS download
ARG TARGETARCH
WORKDIR /download
RUN case "$TARGETARCH" in \
      arm64) file=bitcoin-2fda7bfc027e-aarch64-linux-gnu.tar.gz sum=c18705e9e98202e095e13bbc5546b5f34fbb4df9bf8bc34ef4553f6d2d1d68bc ;; \
      amd64) file=bitcoin-2fda7bfc027e-x86_64-linux-gnu.tar.gz sum=c76b58a078e3e5fcc4597f50d9f9d15da8d11a5d8cf0831ab62970329bfb6115 ;; \
    esac \
    && wget -q "https://github.com/benthecarman/bitcoin/releases/download/mutinynet-inq-template-hash/$file" \
    && echo "$sum  $file" | sha256sum -c \
    && tar -xzf "$file" --strip-components=2 bitcoin-2fda7bfc027e/bin/bitcoind bitcoin-2fda7bfc027e/bin/bitcoin-cli \
    && mkdir signet

FROM gcr.io/distroless/cc-debian13:nonroot@sha256:147226966a55b5d45e282d5c504872f2b0abcc2ef2a3a7eba44f8e175f872bdd
COPY --from=download /download/bitcoind /download/bitcoin-cli /usr/local/bin/
COPY bitcoin.conf /home/nonroot/.bitcoin/bitcoin.conf
COPY --from=download --chown=nonroot:nonroot /download/signet /home/nonroot/.bitcoin/signet
VOLUME /home/nonroot/.bitcoin/signet
CMD ["bitcoind"]
