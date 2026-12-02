// Resize the complete authored corner in sections: preserve the carriageway
// width while shortening its long approach arms to the tile connection points.
// Every source pixel remains represented; the original files are unchanged.
export function drawNormalRoadCorner(context, image, x, y, size, rotation) {
  const scale = size / 239;
  const halfWidth = 76.5;
  const sourceX = [0, 351, 504, 619];
  const targetX = [-size / 2, -halfWidth * scale, halfWidth * scale, (halfWidth + 115) * scale];
  const sourceY = [0, 113, 120, 179, 185, 194, 200, 256, 263, 606];
  // The horizontal arm is three source pixels narrower than the vertical arm.
  // Match its curb and centre-line boundaries to the rotated straight sprite.
  const targetY = [-189.5, -76.5, -69.5, -9.5, -3.5, 5.5, 11.5, 69.5, 76.5].map(value => value * scale);
  targetY.push(size / 2);
  context.save();
  context.translate(x, y);
  context.rotate(rotation);
  for (let row = 0; row < sourceY.length - 1; row += 1) {
    for (let column = 0; column < sourceX.length - 1; column += 1) {
      context.drawImage(image,
        sourceX[column], sourceY[row], sourceX[column + 1] - sourceX[column], sourceY[row + 1] - sourceY[row],
        targetX[column], targetY[row], targetX[column + 1] - targetX[column], targetY[row + 1] - targetY[row]);
    }
  }
  context.restore();
}
