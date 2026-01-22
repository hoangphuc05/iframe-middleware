const express = require('express');
const axios = require('axios');
const app = express();
const PORT = 3000;

app.get('/proxy', async (req, res) => {
    const { url } = req.query;

    if (!url) {
        return res.status(400).send('Missing url parameter. Usage: /proxy?url=https://example.com');
    }

    try {
        const response = await axios({
            method: 'get',
            url: url,
            responseType: 'stream',
            validateStatus: () => true // Accept all status codes
        });

        // Copy status code
        res.status(response.status);

        // Copy all headers unless we need to strip/modify them
        Object.keys(response.headers).forEach(key => {
            const lowerKey = key.toLowerCase();

            // Strip headers that block iframes
            if (lowerKey === 'x-frame-options' ||
                lowerKey === 'content-security-policy' ||
                lowerKey === 'content-security-policy-report-only') {
                return;
            }

            res.setHeader(key, response.headers[key]);
        });

        // Add permissive CORS headers just in case
        res.setHeader('Access-Control-Allow-Origin', '*');

        const contentType = response.headers['content-type'] || '';

        if (contentType.includes('text/html')) {
            // Buffer the response to modify HTML
            let htmlData = '';
            response.data.on('data', (chunk) => {
                htmlData += chunk.toString();
            });

            response.data.on('end', () => {
                // Inject base tag and history patch
                // Handle different HTML structures (with or without head)
                const baseTag = `<base href="${url}">`;
                const historyPatch = `
                <script>
                    (function() {
                        const originalPushState = history.pushState;
                        const originalReplaceState = history.replaceState;
                        
                        history.pushState = function(state, title, url) {
                            console.log('Proxy intercepted history.pushState:', url);
                            // Call original with null url to avoid SecurityError
                            return originalPushState.apply(this, [state, title, null]);
                        };
                        
                        history.replaceState = function(state, title, url) {
                            console.log('Proxy intercepted history.replaceState:', url);
                            return originalReplaceState.apply(this, [state, title, null]);
                        };
                    })();
                </script>
                `;

                const injection = historyPatch + baseTag;
                let modifiedHtml = htmlData;

                if (modifiedHtml.includes('<head>')) {
                    modifiedHtml = modifiedHtml.replace('<head>', `<head>${injection}`);
                } else if (modifiedHtml.includes('<body>')) {
                    modifiedHtml = modifiedHtml.replace('<body>', `<head>${injection}</head><body>`);
                } else {
                    // Just prepend if no clear structure
                    modifiedHtml = injection + modifiedHtml;
                }

                res.send(modifiedHtml);
            });
        } else {
            // Pipe non-HTML data directly
            response.data.pipe(res);
        }

    } catch (error) {
        console.error('Proxy Error:', error.message);
        res.status(500).send('Error proxying request: ' + error.message);
    }
});

app.use(express.static('public'));

app.listen(PORT, () => {
    console.log(`Proxy server running on http://localhost:${PORT}`);
    console.log(`Example: http://localhost:${PORT}/proxy?url=https://www.google.com`);
});
