# STUB do worker backend: só para o compose subir. O worker de UI substitui esta pasta.
FROM busybox:1.36
WORKDIR /www
COPY index.html .
EXPOSE 3000
CMD ["httpd", "-f", "-v", "-p", "3000", "-h", "/www"]
