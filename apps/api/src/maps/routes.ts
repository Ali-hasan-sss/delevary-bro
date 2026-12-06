import { Router } from "express";
import { loadOsmTile, parseTileCoordinate } from "./tiles.js";

export function mapsRouter(): Router {
  const router = Router();
  router.get("/maps/tiles/:z/:x/:y", async (req, res) => {
    const coordinate = parseTileCoordinate(
      req.params.z ?? "",
      req.params.x ?? "",
      req.params.y ?? "",
    );
    if (!coordinate) {
      res.status(400).end();
      return;
    }
    try {
      const tile = await loadOsmTile(coordinate.z, coordinate.x, coordinate.y);
      res.setHeader("Content-Type", tile.contentType);
      res.setHeader("Cache-Control", "public, max-age=86400");
      res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
      res.status(200).end(Buffer.from(tile.body));
    } catch {
      res.status(502).end();
    }
  });
  return router;
}
