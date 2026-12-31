import asyncio, json, edge_tts

async def main():
    lines = json.load(open('out/lines.json'))
    for i, l in enumerate(lines):
        for attempt in range(3):
            try:
                words = []
                c = edge_tts.Communicate(l['text'], l['voice'], rate=l.get('rate', '+0%'),
                                         pitch=l.get('pitch', '+0Hz'), boundary='WordBoundary')
                with open(f'out/line{i}.mp3', 'wb') as f:
                    async for chunk in c.stream():
                        if chunk['type'] == 'audio':
                            f.write(chunk['data'])
                        elif chunk['type'] == 'WordBoundary':
                            words.append({'t': chunk['offset'] / 1e7, 'w': chunk['text']})
                l['words'] = words
                break
            except Exception as e:
                if attempt == 2:
                    raise
                print('voice retry', e)
                await asyncio.sleep(5)
        print(f"voice {i + 1}/{len(lines)}: {l['who']}")
    json.dump(lines, open('out/lines.json', 'w'))

asyncio.run(main())
